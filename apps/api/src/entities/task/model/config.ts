export const TASK_SEARCH_RRF_K = 50;
export const TASK_SEARCH_VECTOR_TOP_K = 20;
export const TASK_SEARCH_TEXT_TOP_K = 20;
export const TASK_SEARCH_CANDIDATES_LIMIT = 15;
export const TASK_SEARCH_DUPLICATES_LIMIT = 5;

// Strict thresholds for task.create duplicate warnings so shared words do not spam alerts.
export const TASK_SEARCH_DEFAULT_MIN_TRGM_SIMILARITY = 0.45;
export const TASK_SEARCH_FTS_MIN_TRGM_OVERLAP = 0.3;
export const TASK_SEARCH_DUPLICATES_MIN_VECTOR_SIMILARITY = 0.78;

// Lower floor for candidate retrieval (e.g. reminder.create) to catch short Russian words and surnames.
export const TASK_SEARCH_CANDIDATES_MIN_TRGM_SIMILARITY = 0.15;

// Soft RRF boost (~1/50 scale): nudges tasks from router-suggested projects upward without
// letting an unrelated task outrank a strong dual-branch (vector + text) match.
export const TASK_SEARCH_PROJECT_BOOST = 0.004;
export const TASK_SEARCH_PROJECT_CANDIDATE_BOOST = 0.002;
