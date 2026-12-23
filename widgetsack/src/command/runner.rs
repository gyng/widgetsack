//! Explicit, bounded shell execution (PowerShell; zsh off Windows) for the CLI widget. No automatic or scheduled runs.
use serde::Serialize;
use std::{process::Stdio, time::Duration};
use tokio::io::{AsyncRead, AsyncReadExt};
const OUTPUT_LIMIT: usize = 64 * 1024;
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandResult {
    pub(super) stdout: String,
    pub(super) stderr: String,
    pub(super) exit_code: Option<i32>,
    pub(super) truncated: bool,
}
async fn read_bounded(mut reader: impl AsyncRead + Unpin) -> std::io::Result<(String, bool)> {
    let mut bytes = Vec::new();
    let mut chunk = [0; 4096];
    let mut truncated = false;
    loop {
        let count = reader.read(&mut chunk).await?;
        if count == 0 {
            break;
        }
        let keep = count.min(OUTPUT_LIMIT - bytes.len());
        bytes.extend_from_slice(&chunk[..keep]);
        truncated |= keep < count;
        // Drain after the limit so a full pipe cannot deadlock the child.
    }
    Ok((String::from_utf8_lossy(&bytes).into_owned(), truncated))
}
fn validate_command(command: &str) -> Result<(), String> {
    if command.trim().is_empty() {
        return Err("Set a command first".into());
    }
    if command.len() > 8192 {
        return Err("Command exceeds 8192 bytes".into());
    }
    Ok(())
}
#[cfg(windows)]
fn shell(command: &str) -> tokio::process::Command {
    let mut process = tokio::process::Command::new("powershell.exe");
    let script = format!(
        "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); \
         $OutputEncoding = [Console]::OutputEncoding; {command}"
    );
    process
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"])
        .arg(script);
    process
}

/// A login shell, so PATH matches the user's terminal (an app launched from Finder has a bare one).
/// It leads its own process group so a timeout can end everything it started.
#[cfg(unix)]
fn shell(command: &str) -> tokio::process::Command {
    let mut process = tokio::process::Command::new("/bin/zsh");
    process.args(["-l", "-c", command]).process_group(0);
    process
}

/// Kills whatever is left of the command's process group, as the job object does on Windows.
#[cfg(unix)]
struct ProcessGroup(u32);
#[cfg(unix)]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        unsafe extern "C" {
            fn killpg(group: i32, signal: i32) -> i32;
        }
        const SIGKILL: i32 = 9;
        // SAFETY: a plain syscall on the group this command created; an empty group is an error we
        // can ignore.
        unsafe { killpg(self.0 as i32, SIGKILL) };
    }
}

pub(super) async fn execute(command: &str, deadline: Duration) -> Result<CommandResult, String> {
    validate_command(command)?;
    let mut process = shell(command);
    process
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    process.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let mut child = process
        .spawn()
        .map_err(|e| format!("Could not start the shell: {e}"))?;
    #[cfg(windows)]
    let _job =
        crate::studio_agent::ProcessJob::attach(child.id().ok_or("Command has no process ID")?)?;
    #[cfg(unix)]
    let _group = ProcessGroup(child.id().ok_or("Command has no process ID")?);
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let work = async {
        let (status, (stdout, out_cut), (stderr, err_cut)) =
            tokio::try_join!(child.wait(), read_bounded(stdout), read_bounded(stderr))?;
        Ok::<_, std::io::Error>(CommandResult {
            stdout,
            stderr,
            exit_code: status.code(),
            truncated: out_cut || err_cut,
        })
    };
    tokio::time::timeout(deadline, work)
        .await
        .map_err(|_| format!("Command timed out after {} seconds", deadline.as_secs()))?
        .map_err(|e| format!("Could not read command output: {e}"))
}
/// Not studio-gated (overlay Command widgets call it), so a non-studio caller may only run a
/// command string configured in the SAVED layout (`layout_grants`); the studio runs unsaved edits.
#[tauri::command]
pub async fn run_widget_command(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    command: String,
) -> Result<CommandResult, String> {
    crate::layout_grants::authorize_saved(&app, window.label(), "command", |grants| {
        grants.allows_command(&command)
    })
    .await?;
    execute(&command, Duration::from_secs(30)).await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_empty_and_oversized_commands() {
        assert!(validate_command("  ").is_err());
        assert!(validate_command(&"x".repeat(8193)).is_err());
        assert!(validate_command("Get-Date").is_ok());
    }
    #[tokio::test]
    async fn caps_output_but_drains_the_pipe() {
        let bytes = vec![b'x'; OUTPUT_LIMIT + 5000];
        let (text, cut) = read_bounded(bytes.as_slice()).await.unwrap();
        assert_eq!(text.len(), OUTPUT_LIMIT);
        assert!(cut);
        assert_eq!(
            read_bounded("hello".as_bytes()).await.unwrap(),
            ("hello".into(), false)
        );
    }
    #[tokio::test]
    async fn handles_empty_and_non_utf8_output() {
        assert_eq!(
            read_bounded(&b""[..]).await.unwrap(),
            (String::new(), false)
        );
        assert_eq!(
            read_bounded(&b"\xff"[..]).await.unwrap(),
            ("�".into(), false)
        );
    }
    #[cfg(windows)]
    #[tokio::test]
    async fn captures_real_process_output_and_exit_status() {
        let result = execute(
            "[Console]::Write('hello'); [Console]::Error.Write('failure'); exit 7",
            Duration::from_secs(15),
        )
        .await
        .unwrap();
        assert_eq!(result.stdout, "hello");
        assert_eq!(result.stderr, "failure");
        assert_eq!(result.exit_code, Some(7));
        let json = serde_json::to_value(result).unwrap();
        assert_eq!(json["exitCode"], 7);
        assert_eq!(json["truncated"], false);
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn runs_in_a_shell_and_reports_output_and_exit_status() {
        let result = execute(
            "printf hello; printf failure >&2; exit 7",
            Duration::from_secs(15),
        )
        .await
        .unwrap();
        assert_eq!(result.stdout, "hello");
        assert!(result.stderr.ends_with("failure"));
        assert_eq!(result.exit_code, Some(7));
    }
    #[cfg(unix)]
    #[tokio::test]
    async fn a_timeout_also_ends_what_the_command_started() {
        unsafe extern "C" {
            fn kill(pid: i32, signal: i32) -> i32;
        }
        let pid_file =
            std::env::temp_dir().join(format!("widgetsack-runner-{}", std::process::id()));
        let command = format!("sleep 60 & echo $! > '{}'; sleep 60", pid_file.display());
        // A login shell can be slow to start, so allow more time until it got as far as `sleep`.
        let mut deadline = Duration::from_millis(250);
        let background: i32 = loop {
            let error = execute(&command, deadline).await.unwrap_err();
            assert!(error.contains("timed out"), "{error}");
            if let Ok(pid) = std::fs::read_to_string(&pid_file)
                .unwrap_or_default()
                .trim()
                .parse()
            {
                break pid;
            }
            deadline *= 2;
            assert!(deadline < Duration::from_secs(30), "the shell never ran");
        };
        std::fs::remove_file(&pid_file).unwrap();
        // SAFETY: signal 0 sends nothing; it only reports whether the process still exists.
        let ended = async {
            while unsafe { kill(background, 0) } == 0 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), ended)
            .await
            .expect("the background process outlived the timeout");
    }
    #[cfg(windows)]
    #[tokio::test]
    async fn times_out_a_process_that_does_not_finish() {
        assert!(
            execute("Start-Sleep -Seconds 60", Duration::from_millis(50))
                .await
                .unwrap_err()
                .contains("timed out")
        );
    }
}
