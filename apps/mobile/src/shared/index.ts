/**
 * Modules partagés avec le site (apps/web/src/lib), lus en place : une seule
 * définition de « ce soir », du week-end, des prix et des catégories.
 * Ces fichiers sont purs (aucun import serveur) ; ne jamais y ajouter
 * `server-only`, Next ou la base sans casser l'appli.
 */
export {
  PARIS_TZ,
  parisParts,
  parisISODate,
  parisWeekStart,
  effectiveEnd,
  isLongRun,
  isDeepNight,
  isOngoing,
  formatTime,
  formatDayLabel,
  formatLongDay,
  formatShortDay,
  formatWhen,
  formatFilmTimes,
  formatFullWhen,
  urgencyBadge,
  formatCountdown,
  formatMonthChip,
  formatMonthLong,
  parisMonthKey,
} from '../../../web/src/lib/paris-time'
export { homeDay, homeIsStale, isOtherDay } from '../../../web/src/lib/home-freshness'
export { hdImageUrl } from '../../../web/src/lib/images'
export { cardPrice, formatPrice, formatPriceShort, formatDistance, formatArrondissement, pluralize, safeUrl, typo } from '../../../web/src/lib/format'
export { CATEGORIES, CATEGORY_BY_SLUG, INTENTS, ARRONDISSEMENTS } from '../../../web/src/lib/events/taxonomy'
export {
  QUIZ_QUESTIONS,
  QUIZ_CATEGORIES,
  QUICK_QUESTION_IDS,
  MIN_ANSWERS,
  ARCHETYPES,
  DIMENSIONS,
  DIMENSION_LABELS,
  scoreQuiz,
} from '../../../web/src/lib/taste-quiz-data'
export type { QuizAnswers, QuizQuestion, Archetype, TasteScores } from '../../../web/src/lib/taste-quiz-data'
export {
  EMPTY_TASTES,
  GENRES,
  GENRE_BY_SLUG,
  MUSIC_CATEGORIES,
  BUDGETS,
  cleanTastes,
  hasTastes,
  tastesToParams,
  tastesSummary,
} from '../../../web/src/lib/tastes'
export type { Tastes, Budget } from '../../../web/src/lib/tastes'
export { cleanFrequency, frequencyMeta } from '../../../web/src/lib/letter/frequency'
export { buildEventParams } from '../../../web/src/lib/events/params'
export { containsBlockedWords, BLOCKED_REVIEW_MESSAGE } from '../../../web/src/lib/review-moderation'
export { agendaState, countLabel, formatHour, premier, understoodChips } from '../../../web/src/lib/agenda-view'
export { eventShareText } from '../../../web/src/lib/share-text'
export { boxAbove, countLine, groupRows, rowTime, rowsIn } from '../../../web/src/lib/map-list'
export type { Box, MapRow, MapRows } from '../../../web/src/lib/map-list'
export {
  BACK_TIMES,
  BUDGETS as EVENING_BUDGETS,
  MARGIN_MIN,
  PEOPLE,
  askedLine,
  changeOne,
  comparedReasons,
  leaveLabel,
  leaveOptions,
  nothingTitle,
  pickThree,
  priceForPeople,
  tightLabel,
  timeline,
} from '../../../web/src/lib/evening/evening'
export type { BackId, BudgetId, LeaveId } from '../../../web/src/lib/evening/evening'
export { findStation, nearestStation, stationBySlug, suggestStations } from '../../../web/src/lib/evening/stations'
export type { EventQuery } from '../../../web/src/lib/events/types'
export type * from '../../../web/src/lib/api-v1/contract'
export type * from '../../../web/src/lib/api-v2/contract'
