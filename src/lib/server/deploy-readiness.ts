// Linux exposes host memory and pressure to the containers on this Coolify host.
// Missing readings must stop deployment. They never affect the regular liveness check.
export function hasDeployHeadroom(meminfo: string, memory: string, io: string): boolean {
	const available = Number(/^MemAvailable:\s+(\d+) kB$/m.exec(meminfo)?.[1]);
	const swapFree = Number(/^SwapFree:\s+(\d+) kB$/m.exec(meminfo)?.[1]);
	function lowPressure(psi: string, limit: number) {
		const match = /^full avg10=([\d.]+) avg60=([\d.]+) /m.exec(psi);
		return Number(match?.[1]) < limit && Number(match?.[2]) < limit;
	}
	return (
		available >= 1024 * 1024 &&
		swapFree >= 512 * 1024 &&
		lowPressure(memory, 3) &&
		lowPressure(io, 10)
	);
}
