import { expect, it } from 'vitest';
import { hasDeployHeadroom } from './deploy-readiness';

const mem = 'MemAvailable:    2275000 kB\nSwapFree:        2110000 kB\n';
const idle =
	'some avg10=1.00 avg60=0.20 avg300=0.05 total=232\nfull avg10=0.00 avg60=0.05 avg300=0.01 total=123\n';

it('allows a healthy host with a RAM and swap reserve', () => {
	expect(hasDeployHeadroom(mem, idle, idle)).toBe(true);
});

it.each([
	[mem.replace('2275000', '203908'), idle, idle],
	[mem.replace('2110000', '52000'), idle, idle],
	[mem, idle.replace('avg10=0.00', 'avg10=3.00'), idle],
	[mem, idle, idle.replace('avg60=0.05', 'avg60=10.00')],
	[mem, '', idle],
	[mem, idle, 'no pressure readings'],
	['', idle, idle]
])('blocks low reserves, stalls and missing observations (%#)', (info, memory, io) => {
	expect(hasDeployHeadroom(info, memory, io)).toBe(false);
});
