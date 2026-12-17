// The owner client resolves the published pair. The object owns timing and serializes all changes.
const ttl = 30 * 60 * 1000;
export const shaOk = (value) =>
	typeof value === "string" && /^[a-f0-9]{40}$/.test(value);

export function parseRelease(action, headers) {
	const sha = headers.get("x-release-sha");
	const candidate = headers.get("x-candidate-sha");
	const id = headers.get("x-release-id");
	if (action === "inspect") {
		if (sha !== null || candidate !== null || id !== null) throw Error();
		return { action };
	}
	if (!shaOk(sha)) throw Error();
	if (["stage", "confirm", "rollback"].includes(action)) {
		if (
			!shaOk(candidate) ||
			candidate === sha ||
			!/^[1-9]\d*$/.test(id) ||
			!Number.isSafeInteger(Number(id))
		)
			throw Error();
		return { action, sha, candidate, releaseId: Number(id) };
	}
	if (candidate !== null || id !== null) throw Error();
	return { action, sha };
}

export function validateRelease(h, clock) {
	if (
		!h ||
		Object.keys(h).length !== 6 ||
		!shaOk(h.candidate) ||
		!shaOk(h.previous) ||
		h.previous === h.candidate ||
		!Number.isSafeInteger(h.expiresAt) ||
		(h.phase === "staged"
			? h.expiresAt !== 0
			: h.expiresAt < ttl || h.expiresAt - ttl > clock) ||
		!Number.isSafeInteger(h.releaseId) ||
		h.releaseId < 1 ||
		!["staged", "confirmed", "rolled_back"].includes(h.phase) ||
		h.primary !== (h.phase === "confirmed" ? h.candidate : h.previous)
	)
		throw Error();
}

export function releaseView(h, pin) {
	if (!h) {
		if (!shaOk(pin)) throw Error();
		return {
			primary: pin,
			previous: null,
			candidate: null,
			expiresAt: 0,
			releaseId: 0,
			phase: "stable",
		};
	}
	return h;
}

export function validUntil(h, sha, now) {
	if (sha === h.primary) return 0;
	if (h.phase === "staged" && sha === h.candidate) return 0;
	if (
		now < h.expiresAt &&
		((h.phase === "confirmed" && sha === h.previous) ||
			(h.phase === "rolled_back" && sha === h.candidate))
	)
		return h.expiresAt;
	return null;
}

export function transition(h, command, now) {
	const { action, sha, candidate, releaseId } = command;
	if (action === "stage" && releaseId > h.releaseId) {
		if (sha !== h.primary || h.phase === "staged" || now < h.expiresAt)
			throw Error();
		return {
			primary: sha,
			previous: sha,
			candidate,
			expiresAt: 0,
			releaseId,
			phase: "staged",
		};
	}
	if (
		releaseId !== h.releaseId ||
		sha !== h.previous ||
		candidate !== h.candidate
	)
		throw Error();
	if (h.phase === "rolled_back") {
		if (action === "rollback") return h;
		throw Error();
	}
	// Neither interruptions nor duplicate requests may shrink or renew a grace window.
	if (action === "stage") return h;
	if (action === "confirm") {
		if (h.phase === "confirmed") return h;
		return {
			...h,
			primary: candidate,
			phase: "confirmed",
			expiresAt: now + ttl,
		};
	}
	if (action === "rollback")
		return { ...h, primary: sha, phase: "rolled_back", expiresAt: now + ttl };
	throw Error();
}
