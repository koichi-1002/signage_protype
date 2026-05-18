import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });

export interface DemographicData {
  age: '10s' | '20s' | '30s' | '40s' | '50s' | '60+';
  gender: 'male' | 'female';
  confidence: number;
}

export async function analyzeDemographics(base64Image: string): Promise<DemographicData | 'rate-limited' | null> {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        {
          parts: [
            { text: "Analyze the person in this image and estimate their age group (10s, 20s, 30s, 40s, 50s, 60+) and gender (male, female). Return the result as JSON." },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: base64Image.split(',')[1] // Remove prefix
              }
            }
          ]
        }
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            age: {
              type: Type.STRING,
              enum: ['10s', '20s', '30s', '40s', '50s', '60+'],
              description: "Estimated age group"
            },
            gender: {
              type: Type.STRING,
              enum: ['male', 'female'],
              description: "Estimated gender"
            },
            confidence: {
              type: Type.NUMBER,
              description: "Confidence score (0-1)"
            }
          },
          required: ["age", "gender", "confidence"]
        }
      }
    });

    const result = JSON.parse(response.text || "{}");
    return result as DemographicData;
  } catch (error: any) {
    if (error?.message?.includes('429') || error?.status === 'RESOURCE_EXHAUSTED' || JSON.stringify(error).includes('429')) {
      return 'rate-limited';
    }
    console.error("Gemini analysis error:", error);
    return null;
  }
}
