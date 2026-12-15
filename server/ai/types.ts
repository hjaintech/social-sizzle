export type AnthropicClient = import('@anthropic-ai/sdk').default
/** Takes the browser's JSON body, returns the JSON to send back. Throw BadRequest for bad input. */
export type AiRoute = (client: AnthropicClient, body: unknown) => Promise<unknown>
export class BadRequest extends Error {}
