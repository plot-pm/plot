// The sandbox of the /plot-implement case: the approval step's end state, the
// plan Approved by Ada in session and pushed on its work branch.
import { adopted, approved, drafted } from '../lib/state.ts';

const { work } = await adopted();
approved(work, drafted(work));
