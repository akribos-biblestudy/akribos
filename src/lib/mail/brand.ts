export const colors = {
	ink: '#17231d',
	green: '#1f543b',
	lime: '#b9db84',
	cream: '#f4f0e7',
	muted: '#68746c',
	white: '#ffffff'
} as const;

export function escapeHtml(value: string): string {
	return value.replace(
		/[&<>"']/g,
		(character) =>
			({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
			character
	);
}
