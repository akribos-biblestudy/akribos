export type AppVersion = readonly [major: number, minor: number, patch: number];

// Use the same components for the request and PostgreSQL's regexp_match.
// Nine digits always fit in an int, including for unexpected GitHub tags.
const component = '(0|[1-9][0-9]{0,8})';
const version = [component, component, component].join('[.]');
const installed = new RegExp(`^${version}$`);
export const appReleasePattern = `^v?${version}$`;

/** Undefined keeps the full browser history. The header only selects display content. */
export function newsAppVersion(request: Request): AppVersion | undefined {
	if (request.headers.get('x-akribos-app') !== '1') return undefined;
	const match = installed.exec(request.headers.get('x-akribos-installed-version') ?? '');
	// 0.9.0 introduced native news. Older clients with that screen send no version.
	if (!match) return [0, 9, 0];
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}
