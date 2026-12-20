import { apiMock } from '../test/fakes';
export default apiMock.default;
export const route = apiMock.route;
export const fetch = apiMock.fetch;
export const webTrigger = { getUrl: async (k: string) => `https://preview.local/webtrigger/${k}` };
