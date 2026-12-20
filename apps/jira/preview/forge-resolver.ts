export const definitions = new Map<string, (req: { payload: unknown; context: unknown }) => Promise<unknown>>();
export default class Resolver {
  define(name: string, fn: (req: { payload: unknown; context: unknown }) => Promise<unknown>) {
    definitions.set(name, fn);
  }
  getDefinitions() {
    return definitions;
  }
}
