import { createTool } from '@runflow-ai/sdk';
import { z } from 'zod';
/**
 * Weather Tool - Get current temperature for any city
 *
 * Uses Open-Meteo API (free, no API key required)
 * Documentation: https://open-meteo.com/
 */
export const getWeather = createTool({
    id: 'get_weather',
    description: 'Get current weather and temperature for a city. Use this when the user asks about weather, temperature, or climate conditions.',
    inputSchema: z.object({
        city: z.string().describe('City name (e.g., "Sao Paulo", "New York", "London")'),
    }),
    execute: async ({ context }) => {
        const { city } = context;
        try {
            const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en`;
            const geoResponse = await fetch(geoUrl);
            if (!geoResponse.ok) {
                return { success: false, error: 'Failed to connect to geocoding service' };
            }
            const geoData = await geoResponse.json();
            if (!geoData.results || geoData.results.length === 0) {
                return {
                    success: false,
                    error: `City "${city}" not found. Try a different spelling or a nearby major city.`,
                };
            }
            const { latitude, longitude, name, country, admin1 } = geoData.results[0];
            const weatherUrl = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&timezone=auto`;
            const weatherResponse = await fetch(weatherUrl);
            if (!weatherResponse.ok) {
                return { success: false, error: 'Failed to fetch weather data' };
            }
            const weatherData = await weatherResponse.json();
            const current = weatherData.current;
            return {
                success: true,
                location: { city: name, region: admin1 || null, country, coordinates: { latitude, longitude } },
                weather: {
                    temperature: `${current.temperature_2m}°C`,
                    feelsLike: `${current.apparent_temperature}°C`,
                    humidity: `${current.relative_humidity_2m}%`,
                    windSpeed: `${current.wind_speed_10m} km/h`,
                    conditions: getWeatherDescription(current.weather_code),
                },
                timestamp: new Date().toISOString(),
            };
        }
        catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error fetching weather',
            };
        }
    },
});
function getWeatherDescription(code) {
    const descriptions = {
        0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
        45: 'Foggy', 48: 'Depositing rime fog',
        51: 'Light drizzle', 53: 'Moderate drizzle', 55: 'Dense drizzle',
        61: 'Slight rain', 63: 'Moderate rain', 65: 'Heavy rain',
        71: 'Slight snow', 73: 'Moderate snow', 75: 'Heavy snow',
        80: 'Slight rain showers', 81: 'Moderate rain showers', 82: 'Violent rain showers',
        95: 'Thunderstorm', 96: 'Thunderstorm with slight hail', 99: 'Thunderstorm with heavy hail',
    };
    return descriptions[code] || 'Unknown conditions';
}
