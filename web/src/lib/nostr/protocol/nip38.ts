export function findUserStatusLink(tags: string[][]): URL | undefined {
	for (const [tagName, value] of tags) {
		if (tagName !== 'r' || value === undefined) {
			continue;
		}
		const url = URL.parse(value);
		if (url !== null) {
			return url;
		}
	}
	return undefined;
}
