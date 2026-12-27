import birch from './birch.ts';
import brisingamen from './brisingamen.ts';
import clay from './clay.ts';
import moss from './moss.ts';
import peat from './peat.ts';
import tobacco from './tobacco.ts';
import tweed from './tweed.ts';

// Every theme members can pick in Settings. With only one here, the choice disappears.
// The one a new member sees first is set in ../pack.ts.
// To add one: copy a file, give it a new id and label, and add it here.
export default [peat, birch, moss, clay, tweed, tobacco, brisingamen];
