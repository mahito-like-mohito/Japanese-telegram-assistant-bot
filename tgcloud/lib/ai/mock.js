
export class AIProvider {
  async generateStructured(prompt, schema, imageBytes = null, mimeType = null, fileReference = null) {
    throw new Error("generateStructured is not implemented");
  }

  async generateStructuredFromFile(prompt, schema, fileReference) {
    return await this.generateStructured(
      prompt,
      schema,
      null,
      fileReference?.mimeType ?? null,
      fileReference,
    );
  }

  async uploadFileForModel(fileBytes, mimeType) {
    throw new Error("uploadFileForModel is not implemented");
  }

  async startFileUpload(fileSize, mimeType) {
    throw new Error("startFileUpload is not implemented");
  }

  async uploadFileChunk(uploadUrl, fileBytes, offset, final = false) {
    throw new Error("uploadFileChunk is not implemented");
  }

  async queryFileUpload(uploadUrl) {
    return null;
  }

  async ensureFileReady(fileReference) {
    return true;
  }

  async deleteModelFile(fileReference) {
    return true;
  }
}

export class MockAIProvider extends AIProvider {
  async generateStructured(prompt, schema, imageBytes = null, mimeType = null) {
    const properties = schema && schema.properties ? schema.properties : {};
    if (Object.prototype.hasOwnProperty.call(properties, "questions")) {
      return {
        questions: Array.from({ length: wantedCount(prompt) }, (_, index) => question(prompt, index)),
      };
    }
    if (Object.prototype.hasOwnProperty.call(properties, "words")) {
      return { words: words() };
    }
    return {
      summary_fa: "تو در این تمرین ساخت جمله با زمان گذشته (～た) را تمرین کرده‌ای.",
      topic: "～た形",
    };
  }

  async uploadFileForModel(fileBytes, mimeType) {
    return {
      uri: `mock://files/${Number(fileBytes?.length ?? 0)}`,
      name: `files/mock-${Number(fileBytes?.length ?? 0)}`,
      mimeType,
    };
  }

  async startFileUpload(fileSize, mimeType) {
    return { uploadUrl: `mock://upload/${Number(fileSize ?? 0)}`, offset: 0 };
  }

  async uploadFileChunk(uploadUrl, fileBytes, offset, final = false) {
    const nextOffset = Number(offset ?? 0) + Number(fileBytes?.length ?? 0);
    if (!final) return { offset: nextOffset, uri: null, name: null };
    return {
      offset: nextOffset,
      uri: `mock://files/${nextOffset}`,
      name: `files/mock-${nextOffset}`,
    };
  }
}

function words() {
  return [
    {
      word: "学校（がっこう）",
      translation_fa: "مدرسه",
      example_en: "学校へ行きます。",
      example_fa: "به مدرسه می‌روم.",
      pos: "noun",
    },
    {
      word: "先生（せんせい）",
      translation_fa: "معلم",
      example_en: "先生は親切です。",
      example_fa: "معلم مهربان است.",
      pos: "noun",
    },
  ];
}

function question(prompt, index) {
  const stem = /(written in Persian|instruction in Persian)/.test(String(prompt ?? ""))
    ? `(${index + 1}) کدام جمله از نظر گرامری درست است؟`
    : `(${index + 1}) Which sentence is grammatically correct?`;
  return {
    question: stem,
    options: [
      "昨日、学校へ行きました。",
      "昨日、学校へ行きます。",
      "昨日、学校に行きました。",
      "昨日、学校に行きます。",
    ],
    correct_index: 0,
    explanation_fa: "زمان گذشته با「た」ساخته می‌شود، پس「行きました」درست است.",
  };
}

function wantedCount(prompt) {
  const match = /exactly (\d+) multiple-choice/.exec(String(prompt ?? ""));
  return match ? Number(match[1]) : 1;
}
