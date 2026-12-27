import birch from './birch.ts';
import clay from './clay.ts';
import moss from './moss.ts';
import peat from './peat.ts';
import tobacco from './tobacco.ts';
import tweed from './tweed.ts';

// Every theme the test build's switcher offers. The live site gets only the one its pack uses.
// To add one: copy a file, give it a new id and label, and add it here.
export default [peat, birch, moss, clay, tweed, tobacco];
