// Count admitted work, including body reads. Never queue requests.
export function concurrency(perPeer = 5, aggregate = 16) {
	if (
		![perPeer, aggregate].every(
			(n) => Number.isSafeInteger(n) && n >= 1 && n <= 32,
		) ||
		perPeer > aggregate
	)
		throw new Error("INVALID_CONCURRENCY");
	const active = new Map<string, number>();
	let total = 0;
	return (peer: string) => {
		const held = active.get(peer) ?? 0;
		if (held >= perPeer || total >= aggregate) return null;
		active.set(peer, held + 1);
		total++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			total--;
			const n = (active.get(peer) ?? 1) - 1;
			if (n === 0) active.delete(peer);
			else active.set(peer, n);
		};
	};
}
