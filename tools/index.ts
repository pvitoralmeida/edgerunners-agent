import { getWeather } from './weather';

/**
 * Agent Tools Registry
 *
 * Register your tools here. The key should match the tool's 'id'.
 */
export const tools = {
  get_weather: getWeather,
};
