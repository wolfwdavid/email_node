export function relativeDate(date: Date, now: Date = new Date()): string {
	const ms = now.getTime() - date.getTime();
	const minutes = Math.floor(ms / 60_000);
	if (minutes < 1) return 'just now';
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const sameYear = date.getFullYear() === now.getFullYear();
	const dayName = date.toLocaleDateString(undefined, { weekday: 'short' });
	const time = date.toLocaleTimeString(undefined, {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	});
	const days = Math.floor(hours / 24);
	if (days < 7) return `${dayName} ${time}`;
	if (sameYear) return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
	return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
