"use node";

import { action, internalAction } from "../_generated/server.js";
import { v } from "convex/values";
import { api, internal } from "../_generated/api.js";
import OpenAI from "openai";
import { isPrivateUserQuestion } from "./questionAccess.js";
import {
  buildEmbeddingTextForStyle,
  buildEmbeddingTextForTone,
  buildEmbeddingTextForTopic,
} from "./promptArchitecture.js";

const OPEN_ROUTER_API_KEY = process.env.OPEN_ROUTER_API_KEY;
if (!OPEN_ROUTER_API_KEY) {
  throw new Error("OPEN_ROUTER_API_KEY environment variable not set!");
}

const openai = new OpenAI({
  baseURL: 'https://openrouter.ai/api/v1',
  apiKey: OPEN_ROUTER_API_KEY,
  timeout: 30000,
  defaultHeaders: {
    'HTTP-Referer': 'https://breaktheiceberg.com',
    'X-Title': 'Break the ice(berg)',
  },
});

export async function embed(text: string | undefined): Promise<number[]> {
  if (!text) {
    return [];
  }

  try {
    const response = await openai.embeddings.create({
      model: "sentence-transformers/all-minilm-l6-v2",
      input: text,
    });

    const vector = response.data[0].embedding;
    // console.log(`Embedded text "${text}"`);
    return vector;
  } catch (error) {
    console.error(`Embedding error for text "${text}":`, error);
    throw error;
  }
}

export const embedQuestion = internalAction({
  args: {
    questionId: v.id("questions"),
  },
  handler: async (ctx, args) => {
    const question = await ctx.runQuery(internal.internal.questions.getQuestionById, {
      id: args.questionId,
    });
    if (!question) {
      return;
    }
    // A question that turned private after this job was queued keeps no embedding, so its
    // wording isn't sent for one.
    if (isPrivateUserQuestion(question)) return;
    // Only embed if there is text
    const textToEmbed = question.text ?? question.customText;
    if (!textToEmbed) return;

    const vector = await embed(textToEmbed);
    await ctx.runMutation(internal.internal.questions.addEmbedding, {
      questionId: args.questionId,
      embedding: vector,
      expectedText: textToEmbed,
    });
  },
});

export const embedTopic = internalAction({
  args: {
    topicId: v.id("topics"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const topic = await ctx.runQuery(api.core.topics.getTopicById, {
      id: args.topicId,
    });
    if (!topic) {
      return null;
    }
    const textToEmbed = buildEmbeddingTextForTopic(topic);

    const vector = await embed(textToEmbed);
    await ctx.runMutation(internal.internal.topics.addTopicEmbedding, {
      topicId: args.topicId,
      embedding: vector,
    });
    return null;
  },
});
export const embedStyle = internalAction({
  args: {
    styleId: v.id("styles"),
  },
  handler: async (ctx, args) => {
    const style = await ctx.runQuery(internal.internal.styles.getStyleBySystemId, {
      id: args.styleId,
    });
    if (!style) {
      return;
    }
    const textToEmbed = buildEmbeddingTextForStyle(style);

    const vector = await embed(textToEmbed);
    await ctx.runMutation(internal.internal.styles.addStyleEmbedding, {
      styleId: args.styleId,
      embedding: vector,
    });
  },
});

export const embedTone = internalAction({
  args: {
    toneId: v.id("tones"),
  },
  handler: async (ctx, args) => {
    const tone = await ctx.runQuery(internal.internal.tones.getToneById, {
      id: args.toneId,
    });
    if (!tone) {
      return;
    }
    const textToEmbed = buildEmbeddingTextForTone(tone);
    if (!textToEmbed) return;

    const vector = await embed(textToEmbed);
    await ctx.runMutation(internal.internal.tones.addToneEmbedding, {
      toneId: args.toneId,
      embedding: vector,
    });
  },
});
