/**
 * Local replacement for `defineContentToolFixture`, which DSH 0.3 no longer
 * exports from `@deepseek-ai/dsh-tools`. The fixture keeps the old contract:
 * its canonical value is the content-block array returned by execute.
 */
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'

interface ContentToolOptions<A = Record<string, unknown>> {
  readonly name: string
  readonly description: string
  readonly parameters: Record<string, unknown>
  readonly execute: (args: A, exec: ToolRunContext) => Promise<ContentBlock[]> | ContentBlock[]
}

export function defineContentToolFixture<A = Record<string, unknown>>(options: ContentToolOptions<A>) {
  const execute = options.execute
  return defineTool({
    name: options.name,
    description: options.description,
    parameters: options.parameters as never,
    output: {
      schema: { type: 'array', items: { type: 'json' } },
      render: (_args, value) => value as unknown as ContentBlock[],
    },
    async execute(args, exec) {
      return await execute(args as A, exec as ToolRunContext) as never
    },
  })
}
