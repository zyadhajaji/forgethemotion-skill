export type Tier = 'fast' | 'smart' | 'max';
export type Hero = 'depth' | 'film' | 'type' | 'webgl';
export type Theme = 'auto' | 'dark' | 'light' | 'cream' | 'mono';
export interface ModelChoice { director?: string; build?: string; review?: string; image?: string; video?: string }

export interface CreateSiteParams {
  prompt?: string;
  fromSlug?: string;
  tier?: Tier;
  niche?: string;
  theme?: Theme;
  hero?: Hero;
  style?: string;
  useImages?: boolean;
  useVideo?: boolean;
  highTicket?: boolean;
  models?: ModelChoice;
}
export interface ImproveParams { passes?: 1 | 2 | 3; tier?: Tier; models?: ModelChoice }

export interface Site { id: string; object: 'site'; created: number; title: string; url: string; download_url: string }
export interface StageUsage { stage: string; model: string; input_tokens: number; output_tokens: number; images: number; video_seconds: number }
export interface Usage { input_tokens: number; output_tokens: number; images: number; video_seconds: number; credits: number; stages: StageUsage[] }
export interface Job {
  id: string; object: 'job'; type: 'generate' | 'variation' | 'improve';
  status: 'running' | 'succeeded' | 'failed'; created: number; completed: number | null; stage: string | null;
  site: Site | null; improved: { before: number; after: number } | null; placeholders: string[];
  usage: Usage; error: { type: string; message: string } | null;
}
export interface Page<T> { object: 'list'; data: T[]; has_more: boolean; first_id: string | null; last_id: string | null }
export interface PagePromise<T> extends PromiseLike<Page<T>>, AsyncIterable<T> {}
export interface Account { object: 'account'; id: string; email: string; plan: string; credits: number; sites: number }
export interface Estimate { object: 'estimate'; type: 'generate' | 'variation' | 'improve'; credits: number; balance: number }
export interface JobEvent { type: 'job.created' | 'job.stage' | 'job.progress' | 'job.warning' | 'job.usage' | 'job.succeeded' | 'job.failed'; created: number; job?: Job; stage?: string; message?: string; usage?: Usage }
export interface WebhookEndpoint { id: string; object: 'webhook_endpoint'; url: string; events: string[]; created: number; secret?: string }
export interface WebhookEvent { id: string; object: 'event'; type: 'job.succeeded' | 'job.failed'; created: number; data: { object: Job } }

export class ForgeError extends Error { status?: number; type?: string; code?: string | null; param?: string | null; requestId?: string | null }
export class APIConnectionError extends ForgeError {}
export class AuthenticationError extends ForgeError {}
export class InsufficientCreditsError extends ForgeError {}
export class PermissionError extends ForgeError {}
export class NotFoundError extends ForgeError {}
export class ConflictError extends ForgeError {}
export class RateLimitError extends ForgeError {}
export class InvalidRequestError extends ForgeError {}
export class OverloadedError extends ForgeError {}
export class JobFailedError extends ForgeError {}

export class ForgeTheMotion {
  constructor(options?: { apiKey?: string; baseURL?: string; maxRetries?: number; timeout?: number; fetch?: typeof fetch });
  account(): Promise<Account>;
  estimate(params: CreateSiteParams & { type?: 'generate' | 'improve'; passes?: number }): Promise<Estimate>;
  sites: {
    create(params: CreateSiteParams, opts?: { idempotencyKey?: string }): Promise<Job>;
    createAndWait(params: CreateSiteParams, opts?: { idempotencyKey?: string; timeout?: number }): Promise<Job>;
    retrieve(slug: string): Promise<Site>;
    list(params?: { limit?: number; after?: string }): PagePromise<Site>;
    download(slug: string): Promise<Uint8Array>;
    improve(slug: string, params?: ImproveParams, opts?: { idempotencyKey?: string }): Promise<Job>;
  };
  jobs: {
    retrieve(id: string): Promise<Job>;
    list(params?: { limit?: number; after?: string }): PagePromise<Job>;
    stream(id: string): AsyncIterable<JobEvent>;
    wait(id: string, opts?: { timeout?: number }): Promise<Job>;
  };
  webhookEndpoints: {
    create(params: { url: string; events?: Array<'job.succeeded' | 'job.failed'> }): Promise<WebhookEndpoint>;
    list(): Promise<Page<WebhookEndpoint>>;
    del(id: string): Promise<{ object: 'webhook_endpoint'; id: string; deleted: true }>;
  };
}
export function verifyWebhook(rawBody: string, signatureHeader: string, secret: string, opts?: { tolerance?: number }): Promise<WebhookEvent>;
export default ForgeTheMotion;
