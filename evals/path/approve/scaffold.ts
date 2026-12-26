// The sandbox of the approval case: the /plot-idea step's end state, the Draft
// plan pushed on its work branch, which is checked out.
import { adopted, drafted } from '../lib/state.ts';

const { work } = await adopted();
drafted(work);
