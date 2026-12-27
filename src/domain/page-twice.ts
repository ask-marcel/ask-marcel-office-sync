import type { ReportEntry } from './report.ts';

// Why a list is refused whose next page is one that was read already. What stands behind that page is not known, and a list
// taken as whole there would show the rest as gone.
export const PAGE_TWICE = 'Microsoft gave the same page of the list two times, so the rest of the list is not known';

// The same for a list of changes. What it brought is good, and nothing says that the rest is gone, so it is filed, no
// cursor goes past the rest, and the source says at each run that it is not whole.
const CUT_SHORT = 'Microsoft gave the same page of the list two times, so only a part was read. Nothing was taken as deleted for that, and the next run asks again';

export const cutShortNotes = (path: string, cutShort: boolean | undefined): ReadonlyArray<ReportEntry> => (cutShort === true ? [{ path, reason: CUT_SHORT }] : []);
