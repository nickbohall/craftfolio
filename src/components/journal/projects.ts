import { toDateString } from '../../lib/forms';
import { personKey } from '../../lib/people';
import { STATUS } from '../ui';

/** What a card in the journal, or on a person's page, needs to know. */
export type JournalProject = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  date_completed: string | null;
  made_for: string | null;
  craft_types: { name: string } | null;
  project_photos: { storage_url: string; is_cover: boolean; sort_order: number }[];
};

export const PROJECT_COLUMNS =
  'id, title, status, created_at, date_completed, made_for, craft_types(name), project_photos(storage_url, is_cover, sort_order)';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

/** The day a project is filed under: when it was finished, else when it was added. */
export const projectDay = (p: JournalProject) => p.date_completed ?? toDateString(new Date(p.created_at));
export const projectYear = (p: JournalProject) => projectDay(p).slice(0, 4);

export function sortProjects(projects: JournalProject[], newestFirst = true): JournalProject[] {
  return [...projects].sort((a, b) => {
    const order = projectDay(a).localeCompare(projectDay(b)) || a.created_at.localeCompare(b.created_at);
    return newestFirst ? -order : order;
  });
}

export type YearSection = { year: string; data: JournalProject[][] };

/** Splits sorted projects into years, each as rows of two cards. */
export function groupByYear(sorted: JournalProject[]): YearSection[] {
  const sections: YearSection[] = [];
  for (const p of sorted) {
    const year = projectYear(p);
    let section = sections[sections.length - 1];
    if (section?.year !== year) sections.push(section = { year, data: [] });
    const row = section.data[section.data.length - 1];
    if (row?.length === 1) row.push(p);
    else section.data.push([p]);
  }
  return sections;
}

/** Lower case, without accents or curly apostrophes, so "macrame" finds Macramé. */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").toLowerCase();

/** Every word typed must appear somewhere: "mom 2025", "blue december". */
export function matchesProject(p: JournalProject, query: string): boolean {
  const day = projectDay(p);
  const person = personKey(p.made_for);
  const text = plain([
    p.title, p.craft_types?.name, person && `made for ${person}`, day.slice(0, 4), MONTHS[Number(day.slice(5, 7)) - 1], STATUS[p.status]?.label,
  ].filter(Boolean).join(' '));
  return plain(query).split(/\s+/).every((word) => text.includes(word));
}

export function coverUrl(p: JournalProject): string | null {
  const photos = p.project_photos ?? [];
  const first = [...photos].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.sort_order - b.sort_order)[0];
  return first?.storage_url ?? null;
}
