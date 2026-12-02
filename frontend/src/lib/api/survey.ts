import { apiFetch, apiGet } from './api'

// The alumni survey and alumni conversion endpoints (see
// backend/docs/surveys-api.md and backend/docs/alumni-conversion-api.md).

export interface SurveyAnswers {
  current_job_title: string
  // A code from INDUSTRIES.
  industry: string
  // Catalog skill names, not labels.
  top_skills: string[]
  preparedness_rating: number
  platform_helpfulness_rating: number
  // Free text, not catalog names.
  suggested_skills: string[]
  platform_feedback: string
}

export interface SurveyResponse extends SurveyAnswers {
  id: string
  submitted_at: string
}

// Save the name, show the label.
export interface CatalogSkill {
  name: string
  label: string
}

export interface ConversionResult {
  role: string
  graduation_date: string
}

// No endpoint returns these, so keep them in sync with INDUSTRY_CHOICES in
// backend/surveys/models.py.
export const INDUSTRIES = [
  { code: 'software', label: 'Software / Tech' },
  { code: 'it_services', label: 'IT services' },
  { code: 'finance', label: 'Finance / Banking' },
  { code: 'healthcare', label: 'Healthcare' },
  { code: 'government', label: 'Government / Defense' },
  { code: 'education', label: 'Education' },
  { code: 'consulting', label: 'Consulting' },
  { code: 'manufacturing', label: 'Manufacturing' },
  { code: 'retail', label: 'Retail / E-commerce' },
  { code: 'telecom', label: 'Telecommunications' },
  { code: 'other', label: 'Other' },
]

// The backend's limits (backend/surveys/serializers.py).
// MAX_SKILLS applies to top_skills and suggested_skills separately.
export const MAX_SKILLS = 5
export const MAX_JOB_TITLE_CHARS = 150
export const MAX_SUGGESTED_SKILL_CHARS = 100
export const MAX_FEEDBACK_CHARS = 2000

// Throws a 404 ApiError if the survey hasn't been submitted yet.
export function getMySurvey(): Promise<SurveyResponse> {
  return apiGet<SurveyResponse>('/api/survey/alumni/')
}

export function submitSurvey(answers: SurveyAnswers): Promise<SurveyResponse> {
  return apiFetch<SurveyResponse>('/api/survey/alumni/', answers, true)
}

export function getSkillCatalog(): Promise<CatalogSkill[]> {
  return apiGet<CatalogSkill[]>('/api/benchmark/skills/')
}

// date is YYYY-MM-DD.
export function convertToAlumni(date: string): Promise<ConversionResult> {
  return apiFetch<ConversionResult>(
    '/api/auth/convert-to-alumni/',
    { graduation_date: date },
    true,
  )
}
