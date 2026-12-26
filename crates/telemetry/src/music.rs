//! What can be heard in a stretch of sound: its tempo and beat, the note being played, the key, and how
//! loud it is. Pure: samples go in, readings come out. The app feeds it what the computer plays.

use std::collections::VecDeque;
use std::f32::consts::TAU;
use std::sync::Arc;

use realfft::num_complex::Complex;
use realfft::{RealFftPlanner, RealToComplex};
use serde::Serialize;

/// The analysis at one moment. Mirrors `Music` in client/src/lib/core/music.ts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct Music {
    /// Beats per minute, once it has been steady for a while.
    pub bpm: Option<f32>,
    /// How far along the current beat is, 0 (just now) to 1.
    pub beat: f32,
    /// The pitch in Hz, when one note stands out.
    pub pitch: Option<f32>,
    /// 0 to 11 is C to B major, 12 to 23 is C to B minor.
    pub key: Option<u8>,
}

/// Tempo: how often to look for the start of a sound (187.5 times a second), and through what window.
const HOP: usize = 256;
const ONSET_FFT: usize = 1024;
/// Up to about 190 Hz.
const BASS_BINS: usize = 5;
/// How much of the past decides the tempo.
const ONSETS: usize = 1500;
const ONSETS_NEEDED: usize = 750;
const BPM_MIN: f32 = 60.0;
const BPM_MAX: f32 = 200.0;
/// How often, in hops, to work out the tempo again.
const TEMPO_EVERY: usize = 94;
/// How much of the sound's changes must repeat with the beat.
const BEAT_STRENGTH: f32 = 0.18;
/// A held note changes less than this.
const CHANGE: f32 = 0.5;
/// This many readings in a row must agree before a tempo is shown or replaced.
const AGREE: usize = 3;

/// Key: a window long enough to tell low notes apart.
const KEY_FFT: usize = 8192;
const KEY_HOP: usize = 4096;
/// About 10 seconds of memory, and how much of it must have sound.
const KEY_FADE: f32 = 0.992;
const KEY_NEEDED: usize = 40;
const KEY_CLEAR: f32 = 0.6;

/// Pitch: works on every fourth sample.
const PITCH_STEP: usize = 4;
const PITCH_WINDOW: usize = 1024;
const PITCH_HOP: usize = 2048;
const PITCH_MIN: f32 = 60.0;
const PITCH_MAX: f32 = 1200.0;
const PITCH_CLEAR: f32 = 0.9;

/// Quieter than this is silence, and after this many seconds of it everything starts over.
const SILENCE: f32 = 1.0e-5;
const FORGET_AFTER: f32 = 2.0;
/// The loudest of the last seconds is brought to this, so that the volume makes no difference.
const LOUD: f32 = 0.5;
const LOUD_FADES: f32 = 5.0;

struct Spectrum {
    fft: Arc<dyn RealToComplex<f32>>,
    window: Vec<f32>,
    input: Vec<f32>,
    output: Vec<Complex<f32>>,
}

impl Spectrum {
    fn new(size: usize) -> Self {
        let fft = RealFftPlanner::new().plan_fft_forward(size);
        Self {
            window: (0..size)
                .map(|i| 0.5 - 0.5 * (TAU * i as f32 / size as f32).cos())
                .collect(),
            input: fft.make_input_vec(),
            output: fft.make_output_vec(),
            fft,
        }
    }

    /// The magnitudes of the last samples.
    fn of(&mut self, samples: &VecDeque<f32>) -> impl Iterator<Item = f32> + '_ {
        let start = samples.len() - self.input.len();
        for (i, slot) in self.input.iter_mut().enumerate() {
            *slot = samples[start + i] * self.window[i];
        }
        // Fails only for buffers of the wrong size, and it made them itself.
        let _ = self.fft.process(&mut self.input, &mut self.output);
        self.output.iter().map(|c| c.norm())
    }
}

pub struct Listener {
    rate: f32,
    samples: VecDeque<f32>,
    /// Samples heard since the start, to know when each part is due.
    heard: usize,
    quiet: usize,
    loudest: f32,
    onset: Spectrum,
    before: Vec<f32>,
    onsets: VecDeque<f32>,
    /// The same for the bass alone, where the beat usually is.
    bass: VecDeque<f32>,
    /// The last tempos worked out, newest at the end.
    tempos: VecDeque<f32>,
    /// Samples to the next beat.
    next_beat: f32,
    tones: Spectrum,
    chroma: [f32; 12],
    chroma_count: usize,
    now: Music,
}

impl Listener {
    pub fn new(rate: u32) -> Self {
        Self {
            rate: rate as f32,
            samples: std::iter::repeat_n(0.0, KEY_FFT).collect(),
            heard: 0,
            quiet: 0,
            loudest: 0.0,
            onset: Spectrum::new(ONSET_FFT),
            before: vec![0.0; ONSET_FFT / 2 + 1],
            onsets: VecDeque::new(),
            bass: VecDeque::new(),
            tempos: VecDeque::new(),
            next_beat: 0.0,
            tones: Spectrum::new(KEY_FFT),
            chroma: [0.0; 12],
            chroma_count: 0,
            now: Music::default(),
        }
    }

    pub fn now(&self) -> Music {
        self.now
    }

    /// Hear the next samples (one channel).
    pub fn hear(&mut self, samples: &[f32]) {
        let fade = 1.0 - 1.0 / (self.rate * LOUD_FADES);
        for sample in samples {
            self.loudest = (self.loudest * fade).max(sample.abs()).max(SILENCE);
            self.samples.pop_front();
            self.samples.push_back(sample / self.loudest * LOUD);
            self.quiet = if sample.abs() < SILENCE {
                self.quiet + 1
            } else {
                0
            };
            self.heard += 1;
            if self.heard.is_multiple_of(HOP) {
                self.hop();
            }
        }
    }

    fn hop(&mut self) {
        if self.quiet as f32 > self.rate * FORGET_AFTER {
            if self.now != Music::default() || !self.onsets.is_empty() {
                *self = Self::new(self.rate as u32);
            }
            return;
        }
        self.onset();
        if self.heard.is_multiple_of(HOP * TEMPO_EVERY) {
            self.tempo();
        }
        if let Some(bpm) = self.now.bpm {
            let period = self.rate * 60.0 / bpm;
            self.next_beat -= HOP as f32;
            if self.next_beat <= 0.0 {
                self.next_beat += period;
            }
            self.now.beat = (1.0 - self.next_beat / period).clamp(0.0, 1.0);
        }
        if self.heard.is_multiple_of(PITCH_HOP) {
            self.now.pitch = self.pitch();
        }
        if self.heard.is_multiple_of(KEY_HOP) {
            self.key();
        }
    }

    /// How much louder each part of the sound became since the last hop: high when something starts.
    fn onset(&mut self) {
        let (mut rise, mut bass) = (0.0, 0.0);
        let spectrum = self.onset.of(&self.samples);
        for (i, (now, before)) in spectrum.zip(&mut self.before).enumerate() {
            // As the ear has it for the whole; as it is for the bass, where the loudest one is the beat.
            rise += ((1.0 + 10.0 * now) / (1.0 + 10.0 * *before)).ln().max(0.0);
            if i < BASS_BINS {
                bass += (now - *before).max(0.0);
            }
            *before = now;
        }
        for (list, value) in [(&mut self.onsets, rise), (&mut self.bass, bass)] {
            if list.len() == ONSETS {
                list.pop_front();
            }
            list.push_back(value);
        }
    }

    fn tempo(&mut self) {
        if self.onsets.len() < ONSETS_NEEDED {
            return;
        }
        let changes = without_trend(&self.onsets);
        let hops_a_minute = self.rate * 60.0 / HOP as f32;
        let Some(bpm) = tempo_of(&changes, hops_a_minute) else {
            self.tempos.clear();
            self.now.bpm = None;
            return;
        };
        if self.tempos.len() == AGREE {
            self.tempos.pop_front();
        }
        self.tempos.push_back(bpm);
        let steady = self
            .tempos
            .iter()
            .all(|other| (other / bpm - 1.0).abs() < 0.03);
        if self.tempos.len() < AGREE || !steady {
            return;
        }
        let bpm = self.tempos.iter().sum::<f32>() / AGREE as f32;
        self.now.bpm = Some(bpm);
        // A sound shows in the window some time after it began: half the window on average.
        let period = hops_a_minute / bpm;
        let late = (ONSET_FFT / 2 / HOP) as f32;
        let since = last_beat(&with_bass(&changes, &self.bass), period) + late;
        self.next_beat = (period - since.rem_euclid(period)) * HOP as f32;
    }

    fn pitch(&self) -> Option<f32> {
        let count = PITCH_WINDOW * PITCH_STEP;
        let start = self.samples.len() - count;
        let sum = |i| -> f32 {
            let from = start + i * PITCH_STEP;
            self.samples.range(from..from + PITCH_STEP).sum()
        };
        let samples: Vec<f32> = (0..PITCH_WINDOW)
            .map(|i| sum(i) / PITCH_STEP as f32)
            .collect();
        pitch_of(&samples, self.rate / PITCH_STEP as f32)
    }

    fn key(&mut self) {
        let bin = self.rate / KEY_FFT as f32;
        let mut heard = [0.0; 12];
        for (i, magnitude) in self.tones.of(&self.samples).enumerate() {
            let hz = i as f32 * bin;
            // Lower notes fall into the same bin, and higher ones are mostly overtones.
            if (100.0..2000.0).contains(&hz) {
                let note = (69.0 + 12.0 * (hz / 440.0).log2()).round() as usize;
                heard[note % 12] += magnitude;
            }
        }
        let total: f32 = heard.iter().sum();
        if total <= 0.0 {
            return;
        }
        for (sum, part) in self.chroma.iter_mut().zip(heard) {
            *sum = *sum * KEY_FADE + part / total;
        }
        self.chroma_count += 1;
        self.now.key = (self.chroma_count >= KEY_NEEDED)
            .then(|| key_of(&self.chroma))
            .flatten();
    }
}

/// The onsets less what is usual around them, so that only the peaks are left.
fn without_trend(onsets: &VecDeque<f32>) -> Vec<f32> {
    const AROUND: usize = 60;
    let mut sums = vec![0.0f64];
    for onset in onsets {
        sums.push(sums[sums.len() - 1] + f64::from(*onset));
    }
    let count = onsets.len();
    (0..count)
        .map(|i| {
            let (from, to) = (i.saturating_sub(AROUND), (i + AROUND).min(count));
            let usual = (sums[to] - sums[from]) / (to - from) as f64;
            (onsets[i] - usual as f32).max(0.0)
        })
        .collect()
}

/// The changes, with those in the bass counting as much as all the others together.
fn with_bass(changes: &[f32], bass: &VecDeque<f32>) -> Vec<f32> {
    let bass = without_trend(bass);
    let total = |list: &[f32]| list.iter().sum::<f32>().max(f32::MIN_POSITIVE);
    let share = 2.0 * total(changes) / total(&bass);
    let both = changes.iter().zip(&bass);
    both.map(|(all, bass)| all + bass * share).collect()
}

/// A list read between its entries.
fn between(list: &[f32], at: f32) -> f32 {
    let i = at as usize;
    match (list.get(i), list.get(i + 1)) {
        (Some(a), Some(b)) => a + (b - a) * at.fract(),
        _ => 0.0,
    }
}

/// The tempo at which the changes repeat best, if they repeat at all.
fn tempo_of(changes: &[f32], hops_a_minute: f32) -> Option<f32> {
    let mean = changes.iter().sum::<f32>() / changes.len() as f32;
    if mean < CHANGE {
        return None;
    }
    let level: Vec<f32> = changes.iter().map(|c| c - mean).collect();
    let longest = (hops_a_minute / BPM_MIN * 4.0) as usize + 2;
    let repeats: Vec<f32> = (0..longest.min(level.len()))
        .map(|lag| {
            let pairs = level.iter().zip(&level[lag..]);
            pairs.map(|(a, b)| a * b).sum::<f32>() / (level.len() - lag) as f32
        })
        .collect();
    if repeats[0] <= 0.0 {
        return None;
    }
    // Four beats on it must repeat too: that tells a beat from chance, and makes it exact.
    let strength = |bpm: f32| {
        let period = hops_a_minute / bpm;
        let beats = (1..=4).map(|n| between(&repeats, period * n as f32));
        beats.sum::<f32>() / 4.0 / repeats[0]
    };
    // Twice and half a tempo repeat as well: prefer the one people would tap.
    let liked = |bpm: f32| (-0.5 * ((bpm / 120.0).log2() / 0.9).powi(2)).exp();
    let steps = ((BPM_MAX - BPM_MIN) * 4.0) as usize;
    let (bpm, _) = (0..=steps)
        .map(|i| BPM_MIN + i as f32 / 4.0)
        .map(|bpm| (bpm, strength(bpm) * liked(bpm)))
        .max_by(|a, b| a.1.total_cmp(&b.1))?;
    (strength(bpm) >= BEAT_STRENGTH).then_some(bpm)
}

/// How many hops ago the last beat was.
fn last_beat(changes: &[f32], period: f32) -> f32 {
    let last = (changes.len() - 1) as f32;
    let sum = |ago: f32| {
        let beats = (0..8).map(|n| last - ago - n as f32 * period);
        beats
            .filter(|at| *at >= 0.0)
            .map(|at| between(changes, at))
            .sum::<f32>()
    };
    (0..period as usize)
        .map(|ago| (ago as f32, sum(ago as f32)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map_or(0.0, |(ago, _)| ago)
}

/// The pitch of one voice or instrument (McLeod's method): how far the sound must shift to match itself.
fn pitch_of(samples: &[f32], rate: f32) -> Option<f32> {
    let longest = ((rate / PITCH_MIN) as usize + 2).min(samples.len() / 2);
    let match_at = |lag: usize| {
        let (mut same, mut size) = (0.0, 0.0);
        for (a, b) in samples.iter().zip(&samples[lag..]) {
            same += a * b;
            size += a * a + b * b;
        }
        if size > 1.0e-6 {
            2.0 * same / size
        } else {
            0.0
        }
    };
    let matches: Vec<f32> = (0..=longest).map(match_at).collect();
    let shortest = (rate / PITCH_MAX) as usize;
    // Past the match with itself, which falls off from lag 0.
    let start = matches.iter().position(|m| *m < 0.0)?.max(shortest);
    let peak = |i: &usize| matches[*i] >= matches[i - 1] && matches[*i] > matches[i + 1];
    let peaks: Vec<usize> = (start.max(1)..longest).filter(peak).collect();
    let best = peaks.iter().map(|i| matches[*i]).fold(0.0, f32::max);
    if best < PITCH_CLEAR {
        return None;
    }
    let first = *peaks.iter().find(|i| matches[**i] >= best * 0.95)?;
    // Between two samples, by the parabola through the peak.
    let exact = |i: usize| {
        let (a, b, c) = (matches[i - 1], matches[i], matches[i + 1]);
        let curve = a - 2.0 * b + c;
        i as f32
            + if curve < 0.0 {
                0.5 * (a - c) / curve
            } else {
                0.0
            }
    };
    // The last of the peaks that belong to it measures the same thing over many waves.
    let mut period = exact(first);
    for i in peaks {
        let waves = (i as f32 / period).round();
        if matches[i] >= PITCH_CLEAR && (i as f32 / period - waves).abs() < 0.2 {
            period = exact(i) / waves;
        }
    }
    Some(rate / period)
}

/// How much each note belongs to a key, from its first (Krumhansl and Kessler).
const MAJOR: [f32; 12] = [
    6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
];
const MINOR: [f32; 12] = [
    6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
];

fn key_of(chroma: &[f32; 12]) -> Option<u8> {
    let alike = |key: usize| {
        let profile = if key < 12 { &MAJOR } else { &MINOR };
        let mean = |list: &[f32; 12]| list.iter().sum::<f32>() / 12.0;
        let (mean_a, mean_b) = (mean(chroma), mean(profile));
        let (mut both, mut a2, mut b2) = (0.0, 0.0, 0.0);
        for note in 0..12 {
            let a = chroma[(note + key) % 12] - mean_a;
            let b = profile[note] - mean_b;
            both += a * b;
            a2 += a * a;
            b2 += b * b;
        }
        both / (a2 * b2).sqrt().max(f32::MIN_POSITIVE)
    };
    (0..24)
        .map(|key| (key, alike(key)))
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .filter(|(_, alike)| *alike >= KEY_CLEAR)
        .map(|(key, _)| key as u8)
}

const NOTES: [&str; 12] = [
    "C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B",
];

/// `A minor`.
pub fn key_name(key: u8) -> String {
    let mode = if key < 12 { "major" } else { "minor" };
    format!("{} {mode}", NOTES[usize::from(key % 12)])
}

/// `A4`.
pub fn note_name(hz: f32) -> String {
    let note = (69.0 + 12.0 * (hz / 440.0).log2()).round() as i32;
    let name = NOTES[note.rem_euclid(12) as usize];
    format!("{name}{}", note.div_euclid(12) - 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: u32 = 48_000;

    /// A drum pattern: a kick on each beat, and a quieter hat between them, over soft noise.
    fn drums(bpm: f32, seconds: f32) -> Vec<f32> {
        let beat = RATE as f32 * 60.0 / bpm;
        let mut seed = 1u32;
        (0..(RATE as f32 * seconds) as usize)
            .map(|i| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = seed as f32 / u32::MAX as f32 - 0.5;
                let kick = (i as f32 % beat) / RATE as f32;
                let hat = ((i as f32 + beat / 2.0) % beat) / RATE as f32;
                (TAU * 60.0 * kick).sin() * (-kick * 25.0).exp() * 0.8
                    + noise * (-hat * 80.0).exp() * 0.3
                    + noise * 0.01
            })
            .collect()
    }

    fn tones(hz: &[f32], seconds: f32) -> Vec<f32> {
        (0..(RATE as f32 * seconds) as usize)
            .map(|i| {
                let t = i as f32 / RATE as f32;
                let voice = |f: &f32| {
                    (TAU * f * t).sin()
                        + 0.5 * (TAU * 2.0 * f * t).sin()
                        + 0.25 * (TAU * 3.0 * f * t).sin()
                };
                0.1 * hz.iter().map(voice).sum::<f32>()
            })
            .collect()
    }

    #[test]
    fn it_finds_the_tempo_and_the_beat() {
        for (bpm, volume) in [(72.0, 1.0), (100.0, 0.1), (128.0, 0.001), (150.0, 1.0)] {
            let mut listener = Listener::new(RATE);
            let sound: Vec<f32> = drums(bpm, 12.0).iter().map(|s| s * volume).collect();
            // The app hands over uneven pieces.
            sound.chunks(777).for_each(|piece| listener.hear(piece));
            let found = listener.now();
            let off = found.bpm.unwrap_or(0.0) - bpm;
            assert!(off.abs() < 1.0, "{bpm}: {found:?}");
            let beat = (12.0 * bpm / 60.0).fract();
            let apart = (found.beat - beat).rem_euclid(1.0);
            assert!(apart.min(1.0 - apart) < 0.1, "{bpm}: {beat} {found:?}");
        }
    }

    #[test]
    fn noise_and_a_held_note_have_no_tempo() {
        let mut seed = 1u32;
        let noise: Vec<f32> = (0..RATE as usize * 12)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                seed as f32 / u32::MAX as f32 - 0.5
            })
            .collect();
        for sound in [noise, tones(&[220.0], 12.0)] {
            let mut listener = Listener::new(RATE);
            listener.hear(&sound);
            assert_eq!(listener.now().bpm, None);
        }
    }

    #[test]
    fn it_finds_the_note_to_within_a_few_cents() {
        for hz in [82.41, 220.0, 440.0, 452.0, 987.77] {
            let mut listener = Listener::new(RATE);
            // After something louder, and quietly itself.
            listener.hear(&drums(120.0, 1.0));
            let quiet: Vec<f32> = tones(&[hz], 0.5).iter().map(|s| s * 0.01).collect();
            listener.hear(&quiet);
            let found = listener.now().pitch.unwrap_or(1.0);
            let cents = 1200.0 * (found / hz).log2();
            assert!(cents.abs() < 5.0, "{hz}: {found} ({cents} cents)");
        }
        assert_eq!(note_name(440.0), "A4");
        assert_eq!(note_name(82.41), "E2");
        assert_eq!(note_name(261.63), "C4");
    }

    #[test]
    fn it_finds_the_key_of_some_chords() {
        let play = |chords: &[[f32; 3]]| {
            let mut listener = Listener::new(RATE);
            for _ in 0..3 {
                chords.iter().for_each(|c| listener.hear(&tones(c, 1.0)));
            }
            listener.now().key.map(key_name)
        };
        let c_major = [
            [261.6, 329.6, 392.0],
            [349.2, 440.0, 523.3],
            [392.0, 493.9, 587.3],
            [261.6, 329.6, 392.0],
        ];
        assert_eq!(play(&c_major).as_deref(), Some("C major"));
        let a_minor = [
            [220.0, 261.6, 329.6],
            [293.7, 349.2, 440.0],
            [329.6, 415.3, 493.9],
            [220.0, 261.6, 329.6],
        ];
        assert_eq!(play(&a_minor).as_deref(), Some("A minor"));
    }

    #[test]
    fn silence_forgets_the_last_song() {
        let mut listener = Listener::new(RATE);
        listener.hear(&drums(120.0, 10.0));
        assert!(listener.now().bpm.is_some());
        listener.hear(&vec![0.0; RATE as usize * 3]);
        assert_eq!(listener.now(), Music::default());
    }

    #[test]
    #[ignore = "measures speed"]
    fn speed() {
        let sound = drums(120.0, 10.0);
        let mut listener = Listener::new(RATE);
        let start = std::time::Instant::now();
        listener.hear(&sound);
        println!("10 s of sound: {:?}", start.elapsed());
    }

    /// What it hears in a 48 kHz, 16-bit stereo recording, each second.
    #[test]
    #[ignore = "needs a recording: WIDGETSACK_WAV=file.wav"]
    fn hears_a_recording() {
        let bytes = std::fs::read(std::env::var("WIDGETSACK_WAV").unwrap()).unwrap();
        let samples = bytes[44..].as_chunks::<2>().0.iter();
        let samples: Vec<f32> = samples
            .map(|b| f32::from(i16::from_le_bytes(*b)) / 32_768.0)
            .collect();
        let mono = samples
            .as_chunks::<2>()
            .0
            .iter()
            .map(|s| (s[0] + s[1]) / 2.0);
        let mut listener = Listener::new(RATE);
        for (second, sound) in mono.collect::<Vec<f32>>().chunks(RATE as usize).enumerate() {
            listener.hear(sound);
            let Music {
                bpm, pitch, key, ..
            } = listener.now();
            let (note, key) = (pitch.map(note_name), key.map(key_name));
            println!("{second:3} s: {bpm:?} BPM, {note:?}, {key:?}");
        }
    }
}
