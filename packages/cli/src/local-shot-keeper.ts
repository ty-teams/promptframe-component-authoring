import { keepLocalStudio } from './local-shot.js';

/** Started by `promptframe shot` and left running for a few minutes, so that the next look does not start from nothing. */
await keepLocalStudio(process.argv[2]!);
