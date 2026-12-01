/**
 * Checkpoint capability plugin for DSH — bare package-name entry.
 *
 * Mounts `/api/checkpoint/*` routes through `ctx.inject(['connection'], ...)`
 * and exposes `dsh.client` to the host's client plugin loader.
 *
 * @module @louisultra/dsh-checkpoint
 */
import type { Context } from '@deepseek-ai/cordis'
import { registerHttp, type ConnectionLike } from './http.ts'

export * as core from './core/index.ts'
export * as tool from './tool/index.ts'

export const name = 'checkpoint-client'
export const inject: string[] = []

interface WorkspaceRegistryLike {
  readonly entities?: Map<string, { readonly path?: unknown }>
}

interface CheckpointServiceLike {
  readonly config?: { readonly storePath?: string }
  readonly withFileWrite?: <T>(path: string, task: () => Promise<T>) => Promise<T>
}

function optionalService<T>(ctx: Context, service: string): T | undefined {
  return (ctx as unknown as { get: (name: string) => unknown }).get(service) as T | undefined
}

function resolveWorkspace(ctx: Context, request?: Request): string {
  const entities = optionalService<WorkspaceRegistryLike>(ctx, 'workspaceRegistry')?.entities
  if (entities instanceof Map && entities.size > 0) {
    const requestedId = request !== undefined ? (() => {
      try {
        return new URL(request.url).searchParams.get('workspace')
      } catch {
        return null
      }
    })() : null
    if (requestedId !== null && requestedId.length > 0) {
      const target = entities.get(requestedId)
      if (typeof target?.path === 'string' && target.path.length > 0) return target.path
    }
    for (const entity of entities.values()) {
      if (typeof entity?.path === 'string' && entity.path.length > 0) return entity.path
    }
  }
  return process.cwd()
}

export const apply = (ctx: Context): void => {
  ctx.inject(['connection'], (inner) => {
    const connection = optionalService<ConnectionLike>(inner, 'connection')
    const service = optionalService<CheckpointServiceLike>(inner, 'checkpoint')
    registerHttp({
      workspace: (request?: Request) => resolveWorkspace(inner, request),
      ...(service?.config?.storePath !== undefined ? { storePath: () => service.config!.storePath! } : {}),
      log: (message: string) => inner.logger?.warn?.(message),
      ...(service?.withFileWrite !== undefined ? { withWrite: service.withFileWrite.bind(service) } : {}),
    }, connection)
  })
}
