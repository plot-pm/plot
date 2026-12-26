// The sandbox of the board case: the /plot-implement step's end state, the
// plan Approved and Started on its pushed work branch, with its brief.
import { adopted, approved, drafted, started } from '../lib/state.ts';

const { work } = await adopted();
const rel = drafted(work);
approved(work, rel);
started(work, rel);
