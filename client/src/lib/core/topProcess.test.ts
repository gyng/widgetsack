import { describe, it, expect } from 'vitest';
import { topMetric, topProcessSensors } from './topProcess';

describe('topMetric', () => {
	it('returns the matching metric, CPU for unknown', () => {
		expect(topMetric('disk').label).toBe('Disk');
		expect(topMetric('gpu').icon).toBe('gpu');
		expect(topMetric('nonsense').id).toBe('cpu');
	});
});

describe('topProcessSensors', () => {
	it('maps each metric to its proc.<id>.top.{name,value} ids', () => {
		expect(topProcessSensors('cpu')).toEqual({
			name: 'proc.cpu.top.name',
			value: 'proc.cpu.top.pct'
		});
		expect(topProcessSensors('disk')).toEqual({
			name: 'proc.disk.top.name',
			value: 'proc.disk.top.bytes'
		});
		expect(topProcessSensors('gpu').value).toBe('proc.gpu.top.bytes');
	});
});
