export type Persona = {
  id: string;
  name: string;
  description: string;
  priorities: string[];
};

export const PERSONAS: Persona[] = [
  {
    id: "beginner",
    name: "Beginner User",
    description: "New to the product category and wants simple explanations.",
    priorities: ["simple explanations", "clear terminology", "getting started"],
  },
  {
    id: "power-user",
    name: "Power User",
    description:
      "Experienced with the category and wants advanced features and specs.",
    priorities: ["advanced features", "technical specs", "workflow efficiency"],
  },
  {
    id: "comparison-shopper",
    name: "Comparison Shopper",
    description:
      "Evaluating multiple options and wants side-by-side comparisons.",
    priorities: ["comparisons", "trade-offs", "option shortlists"],
  },
  {
    id: "skeptic",
    name: "Skeptic",
    description: "Doubts marketing claims and wants honest reviews.",
    priorities: ["honest feedback", "limitations", "evidence-based claims"],
  },
  {
    id: "budget-buyer",
    name: "Budget Buyer",
    description: "Price-sensitive and wants the best value for money.",
    priorities: ["affordability", "value for money", "cost efficiency"],
  },
  {
    id: "enterprise-buyer",
    name: "Enterprise Buyer",
    description:
      "B2B-focused and wants compliance, integration, and support details.",
    priorities: ["compliance", "integration", "support and reliability"],
  },
  {
    id: "developer",
    name: "Developer",
    description: "Technical user who wants APIs, SDKs, and integration docs.",
    priorities: ["API details", "SDKs", "integration documentation"],
  },
  {
    id: "reviewer",
    name: "Reviewer",
    description:
      "Content creator who wants a comprehensive overview for a review article.",
    priorities: [
      "comprehensive coverage",
      "notable features",
      "review-ready insights",
    ],
  },
];
