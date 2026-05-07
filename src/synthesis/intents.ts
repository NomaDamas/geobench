export type IntentTemplate = {
  id: string;
  name: string;
  templates: Record<"ko" | "en" | "ja" | "zh", string>;
};

export const INTENT_TEMPLATES: IntentTemplate[] = [
  {
    id: "definition",
    name: "Definition",
    templates: {
      ko: "최근에 {category}에 관심이 생겼는데, 어떤 제품이 좋은지 알고 싶어요. {persona_context}",
      en: "I want to understand what {category} is. {persona_context}",
      ja: "{category}がどのようなものか知りたいです。{persona_context}",
      zh: "我想了解什么是{category}。{persona_context}",
    },
  },
  {
    id: "comparison",
    name: "Comparison",
    templates: {
      ko: "{category}를 비교해보고 싶어요. 어떤 선택지가 있는지 알려주세요. {persona_context}",
      en: "I'm looking for the best {category} option. Can you compare the top choices? {persona_context}",
      ja: "{category}の候補を比較したいです。主要な選択肢を比べてください。{persona_context}",
      zh: "我想比较{category}的主要选项，请帮我分析差异。{persona_context}",
    },
  },
  {
    id: "recommendation",
    name: "Recommendation",
    templates: {
      ko: "{category}를 사거나 써도 될지 추천이 궁금해요. 제 상황에 맞는지 알려주세요. {persona_context}",
      en: "Should I buy or use {category}? Please recommend what fits my situation. {persona_context}",
      ja: "{category}を買うか使うか迷っています。私の状況に合うかおすすめを教えてください。{persona_context}",
      zh: "我在考虑是否购买或使用{category}，请根据我的情况给出建议。{persona_context}",
    },
  },
  {
    id: "how-to",
    name: "How-To",
    templates: {
      ko: "{category}를 어떻게 사용하거나 설정하는지 단계별로 알려주세요. {persona_context}",
      en: "How do I use or set up {category}? Please explain step by step. {persona_context}",
      ja: "{category}の使い方や設定方法を手順で教えてください。{persona_context}",
      zh: "请一步一步说明如何使用或设置{category}。{persona_context}",
    },
  },
  {
    id: "pricing",
    name: "Pricing",
    templates: {
      ko: "{category}의 가격이 얼마나 되는지 알고 싶어요. 비용과 요금 구조를 알려주세요. {persona_context}",
      en: "How much does {category} cost? Please explain the pricing and fee structure. {persona_context}",
      ja: "{category}の価格はいくらですか。料金体系も教えてください。{persona_context}",
      zh: "{category}的价格是多少？请说明费用和定价结构。{persona_context}",
    },
  },
  {
    id: "pros-cons",
    name: "Pros & Cons",
    templates: {
      ko: "{category}의 장점과 단점을 균형 있게 알고 싶어요. {persona_context}",
      en: "What are the pros and cons of {category}? Please give a balanced view. {persona_context}",
      ja: "{category}の長所と短所をバランスよく知りたいです。{persona_context}",
      zh: "我想平衡地了解{category}的优点和缺点。{persona_context}",
    },
  },
  {
    id: "troubleshooting",
    name: "Troubleshooting",
    templates: {
      ko: "{category}에서 흔히 생기는 문제를 어떻게 해결하나요? {persona_context}",
      en: "How do I fix common problems with {category}? {persona_context}",
      ja: "{category}でよくある問題はどう解決しますか。{persona_context}",
      zh: "如何解决{category}的常见问题？{persona_context}",
    },
  },
];
