/** Launcher deployment options shared by the node and browser halves. */
import z from '@deepseek-ai/schemastery'

/** Options the sidebar launcher reads at render time. */
export interface LauncherOptions {
  /** Feedback destination; the profile patch supplies it per deployment. */
  feedbackUrl: string
}

/** Validate launcher options supplied by the profile patch. */
export const LauncherOptionsSchema: z<Partial<LauncherOptions>, LauncherOptions> = z.object({
  feedbackUrl: z.string().pattern(/^https?:\/\/[^\s]+$/)
    .default('https://api.thaumoctopus.com/feedback'),
})

/** Page global carrying launcher options before browser plugins activate. */
export const LAUNCHER_OPTIONS_GLOBAL = '__THAUMOCTOPUS_LAUNCHER__'
