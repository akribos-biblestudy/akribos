import { allWeekdays, isoDateAt, type PlanSpec, type PlanUnit } from './model';

export const dayNames = [
	'Montag',
	'Dienstag',
	'Mittwoch',
	'Donnerstag',
	'Freitag',
	'Samstag',
	'Sonntag'
];
export const workWeek = allWeekdays.slice(0, 5);

export function rhythmLabel(weekdays: number[] = allWeekdays) {
	if (weekdays.length === 7) return 'Jeden Tag';
	if (weekdays.length === 5 && workWeek.every((day) => weekdays.includes(day)))
		return 'Montag bis Freitag';
	return weekdays.map((day) => dayNames[day - 1]!.slice(0, 2)).join(', ');
}

export const singular: Record<PlanUnit, string> = {
	Tage: 'Tag',
	Wochen: 'Woche',
	Monate: 'Monat',
	Jahre: 'Jahr'
};
export function durationLabel({ amount, unit }: Pick<PlanSpec, 'amount' | 'unit'>) {
	return amount + ' ' + (amount === 1 ? singular[unit] : unit);
}

const calendarDate = new Intl.DateTimeFormat('de-DE', {
	weekday: 'short',
	day: 'numeric',
	month: 'short',
	timeZone: 'UTC'
});

export function readingDate(start: string, offset: number) {
	return calendarDate.format(new Date(isoDateAt(start, offset) + 'T00:00:00Z'));
}
