export interface AIProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKeyEnv: string;
  modelsEndpoint: string;
  chatEndpoint: string;
  description: string;
  website: string;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  defaultModels: string[];
  pricing?: { input: number; output: number; currency: string };
}

export const AI_PROVIDERS: AIProvider[] = [
  { id: "opencode", name: "OpenCode Zen", baseUrl: "https://opencode.ai/zen/v1", apiKeyEnv: "OPENCODE_API_KEY", modelsEndpoint: "/models", chatEndpoint: "/chat/completions", description: "Gateway de modelos do OpenCode", website: "https://opencode.ai", supportsStreaming: true, supportsTools: true, supportsVision: false, defaultModels: [] },
  { id: "freeapi", name: "FreeAPI", baseUrl: "", apiKeyEnv: "FREEAPI_API_KEY", modelsEndpoint: "/models", chatEndpoint: "/chat/completions", description: "Endpoint compatível com OpenAI; informe --url", website: "", supportsStreaming: true, supportsTools: true, supportsVision: false, defaultModels: [] },
  { id: "custom", name: "Personalizado", baseUrl: "", apiKeyEnv: "CUSTOM_API_KEY", modelsEndpoint: "/models", chatEndpoint: "/chat/completions", description: "Qualquer endpoint compatível com OpenAI; informe --url", website: "", supportsStreaming: true, supportsTools: true, supportsVision: false, defaultModels: [] },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKeyEnv: "OPENROUTER_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Acesso unificado a centenas de modelos (OpenAI, Anthropic, Google, Meta, etc.)",
    website: "https://openrouter.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["openrouter/auto", "anthropic/claude-3.5-sonnet", "openai/gpt-4o", "google/gemini-pro-1.5", "meta-llama/llama-3.1-405b"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "infinityrouter",
    name: "InfinityRouter",
    baseUrl: "https://api.infinityrouter.com/v1",
    apiKeyEnv: "INFINITYROUTER_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Roteador de modelos de IA com foco em custo-benefício",
    website: "https://infinityrouter.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["infinityrouter/auto", "claude-3.5-sonnet", "gpt-4o", "gemini-1.5-pro"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "nvidia",
    name: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKeyEnv: "NVIDIA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos otimizados da NVIDIA (Nemotron, Llama, Mistral, etc.)",
    website: "https://www.nvidia.com/en-us/ai-data-science/",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["nvidia/nemotron-3-ultra", "nvidia/llama-3.1-nemotron-70b", "meta/llama-3.1-405b-instruct"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    apiKeyEnv: "OPENAI_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos GPT da OpenAI (GPT-4o, GPT-4, GPT-3.5, etc.)",
    website: "https://openai.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["gpt-4o", "gpt-4o-mini", "gpt-4-turbo", "gpt-3.5-turbo"],
    pricing: { input: 5, output: 15, currency: "USD" }
  },
  {
    id: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    modelsEndpoint: "/v1/models",
    chatEndpoint: "/v1/messages",
    description: "Modelos Claude da Anthropic (Claude 3.5 Sonnet, Opus, Haiku)",
    website: "https://anthropic.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["claude-3-5-sonnet-20241022", "claude-3-opus-20240229", "claude-3-haiku-20240307"],
    pricing: { input: 3, output: 15, currency: "USD" }
  },
  {
    id: "google",
    name: "Google AI (Gemini)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    apiKeyEnv: "GOOGLE_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/models",
    description: "Modelos Gemini do Google (Gemini 1.5 Pro, Flash, etc.)",
    website: "https://ai.google.dev",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["gemini-1.5-pro", "gemini-1.5-flash", "gemini-1.0-pro"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "unorouter",
    name: "UnoRouter",
    baseUrl: "https://api.unorouter.com/v1",
    apiKeyEnv: "UNOROUTER_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Roteador de modelos com foco em privacidade e custo",
    website: "https://unorouter.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["unorouter/auto", "claude-3.5-sonnet", "gpt-4o", "llama-3.1-405b"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "groq",
    name: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKeyEnv: "GROQ_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência ultra-rápida com LPUs (Llama, Mixtral, Gemma)",
    website: "https://groq.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["llama-3.1-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768", "gemma2-9b-it"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "together",
    name: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    apiKeyEnv: "TOGETHER_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Plataforma de modelos open-source (Llama, Mixtral, Qwen, etc.)",
    website: "https://together.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/Meta-Llama-3.1-405B-Instruct-Turbo", "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo", "Qwen/Qwen2.5-72B-Instruct"],
    pricing: { input: 0.88, output: 0.88, currency: "USD" }
  },
  {
    id: "fireworks",
    name: "Fireworks AI",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    apiKeyEnv: "FIREWORKS_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência rápida de modelos open-source",
    website: "https://fireworks.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["accounts/fireworks/models/llama-v3p1-405b-instruct", "accounts/fireworks/models/llama-v3p1-70b-instruct"],
    pricing: { input: 0.9, output: 0.9, currency: "USD" }
  },
  {
    id: "perplexity",
    name: "Perplexity AI",
    baseUrl: "https://api.perplexity.ai",
    apiKeyEnv: "PERPLEXITY_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos de busca e raciocínio (Sonar, Llama)",
    website: "https://perplexity.ai",
    supportsStreaming: true,
    supportsTools: false,
    supportsVision: false,
    defaultModels: ["llama-3.1-sonar-large-128k-online", "llama-3.1-sonar-small-128k-online"],
    pricing: { input: 1, output: 1, currency: "USD" }
  },
  {
    id: "deepinfra",
    name: "DeepInfra",
    baseUrl: "https://api.deepinfra.com/v1/openai",
    apiKeyEnv: "DEEPINFRA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência serverless de modelos open-source",
    website: "https://deepinfra.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/Meta-Llama-3.1-405B-Instruct", "meta-llama/Meta-Llama-3.1-70B-Instruct", "microsoft/WizardLM-2-8x22B"],
    pricing: { input: 0.8, output: 0.8, currency: "USD" }
  },
  {
    id: "hyperbolic",
    name: "Hyperbolic",
    baseUrl: "https://api.hyperbolic.xyz/v1",
    apiKeyEnv: "HYPERBOLIC_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "GPU marketplace para inferência de IA",
    website: "https://hyperbolic.xyz",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/Llama-3.1-405B-Instruct", "meta-llama/Llama-3.1-70B-Instruct"],
    pricing: { input: 0.7, output: 0.7, currency: "USD" }
  },
  {
    id: "replicate",
    name: "Replicate",
    baseUrl: "https://api.replicate.com/v1",
    apiKeyEnv: "REPLICATE_API_TOKEN",
    modelsEndpoint: "/models",
    chatEndpoint: "/predictions",
    description: "Execução de modelos via API (Llama, Stable Diffusion, etc.)",
    website: "https://replicate.com",
    supportsStreaming: true,
    supportsTools: false,
    supportsVision: true,
    defaultModels: ["meta/llama-3.1-405b-instruct", "meta/llama-3.1-70b-instruct"],
    pricing: { input: 1.5, output: 1.5, currency: "USD" }
  },
  {
    id: "huggingface",
    name: "Hugging Face Inference",
    baseUrl: "https://api-inference.huggingface.co/v1",
    apiKeyEnv: "HF_TOKEN",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência de modelos do Hugging Face Hub",
    website: "https://huggingface.co",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/Meta-Llama-3.1-405B-Instruct", "mistralai/Mistral-Large-Instruct-2407"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "cohere",
    name: "Cohere",
    baseUrl: "https://api.cohere.ai/compatibility/v1",
    apiKeyEnv: "COHERE_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Command R/R+ para RAG e agentes (endpoint compatível com OpenAI)",
    website: "https://cohere.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["command-r-plus", "command-r", "command-light"],
    pricing: { input: 3, output: 15, currency: "USD" }
  },
  {
    id: "mistral",
    name: "Mistral AI",
    baseUrl: "https://api.mistral.ai/v1",
    apiKeyEnv: "MISTRAL_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Mistral (Large, Medium, Small, Codestral)",
    website: "https://mistral.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["mistral-large-latest", "mistral-medium-latest", "codestral-latest"],
    pricing: { input: 2, output: 6, currency: "USD" }
  },
  {
    id: "ai21",
    name: "AI21 Labs",
    baseUrl: "https://api.ai21.com/studio/v1",
    apiKeyEnv: "AI21_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Jamba e Jurassic para tarefas complexas",
    website: "https://ai21.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["jamba-1.5-large", "jamba-1.5-mini"],
    pricing: { input: 2, output: 8, currency: "USD" }
  },
  {
    id: "xai",
    name: "xAI (Grok)",
    baseUrl: "https://api.x.ai/v1",
    apiKeyEnv: "XAI_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelo Grok da xAI com acesso ao X (Twitter)",
    website: "https://x.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["grok-beta", "grok-vision-beta"],
    pricing: { input: 5, output: 15, currency: "USD" }
  },
  {
    id: "cerebras",
    name: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    apiKeyEnv: "CEREBRAS_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência ultra-rápida com wafers-scale engines",
    website: "https://cerebras.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["llama3.1-70b", "llama3.1-8b"],
    pricing: { input: 0.6, output: 0.6, currency: "USD" }
  },
  {
    id: "sambanova",
    name: "SambaNova",
    baseUrl: "https://api.sambanova.ai/v1",
    apiKeyEnv: "SAMBANOVA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Plataforma de IA para empresas com modelos Llama",
    website: "https://sambanova.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["Meta-Llama-3.1-405B", "Meta-Llama-3.1-70B"],
    pricing: { input: 1, output: 1, currency: "USD" }
  },
  {
    id: "anyscale",
    name: "Anyscale Endpoints",
    baseUrl: "https://api.endpoints.anyscale.com/v1",
    apiKeyEnv: "ANYSCALE_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Ray-based inferência escalável de modelos open-source",
    website: "https://anyscale.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/Llama-3.1-405B-Instruct", "meta-llama/Llama-3.1-70B-Instruct"],
    pricing: { input: 0.9, output: 0.9, currency: "USD" }
  },
  {
    id: "baseten",
    name: "Baseten",
    baseUrl: "https://inference.baseten.co/v1",
    apiKeyEnv: "BASETEN_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Deploy e inferência de modelos ML personalizados",
    website: "https://baseten.co",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 1, output: 1, currency: "USD" }
  },
  {
    id: "runpod",
    name: "RunPod",
    baseUrl: "https://api.runpod.ai/v1",
    apiKeyEnv: "RUNPOD_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "GPU cloud para inferência e treinamento",
    website: "https://runpod.io",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.8, output: 0.8, currency: "USD" }
  },
  {
    id: "vastai",
    name: "Vast.ai",
    baseUrl: "https://api.vast.ai/v1",
    apiKeyEnv: "VASTAI_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Marketplace de GPUs para inferência de IA",
    website: "https://vast.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.7, output: 0.7, currency: "USD" }
  },
  {
    id: "lambda",
    name: "Lambda Labs",
    baseUrl: "https://api.lambdalabs.com/v1",
    apiKeyEnv: "LAMBDA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "GPU cloud para IA com modelos otimizados",
    website: "https://lambdalabs.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.9, output: 0.9, currency: "USD" }
  },
  {
    id: "octoai",
    name: "OctoAI",
    baseUrl: "https://api.octoai.run/v1",
    apiKeyEnv: "OCTOAI_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Plataforma de inferência otimizada para modelos generativos",
    website: "https://octoai.cloud",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b", "mixtral-8x7b"],
    pricing: { input: 0.8, output: 0.8, currency: "USD" }
  },
  {
    id: "lepton",
    name: "Lepton AI",
    baseUrl: "https://api.lepton.ai/v1",
    apiKeyEnv: "LEPTON_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Plataforma serverless para modelos de IA",
    website: "https://lepton.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.7, output: 0.7, currency: "USD" }
  },
  {
    id: "friendliai",
    name: "FriendliAI",
    baseUrl: "https://api.friendli.ai/v1",
    apiKeyEnv: "FRIENDLI_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência otimizada para modelos open-source",
    website: "https://friendli.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.8, output: 0.8, currency: "USD" }
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    baseUrl: "http://127.0.0.1:11434",
    apiKeyEnv: "",
    modelsEndpoint: "/v1/models",
    chatEndpoint: "/v1/chat/completions",
    description: "Modelos locais via Ollama (privado, offline, gratuito) — não precisa de API key",
    website: "https://ollama.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama3.1:70b", "llama3.1:8b", "mistral:7b", "codellama:7b"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos DeepSeek V3 e R1 (raciocínio e código)",
    website: "https://deepseek.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["deepseek-chat", "deepseek-reasoner"],
    pricing: { input: 0.27, output: 1.1, currency: "USD" }
  },
  {
    id: "moonshot",
    name: "Moonshot (Kimi)",
    baseUrl: "https://api.moonshot.cn/v1",
    apiKeyEnv: "MOONSHOT_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Kimi de contexto longo",
    website: "https://moonshot.cn",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["moonshot-v1-128k", "moonshot-v1-32k", "moonshot-v1-8k"],
    pricing: { input: 0, output: 0, currency: "CNY" }
  },
  {
    id: "zhipu",
    name: "Zhipu AI (GLM)",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    apiKeyEnv: "ZHIPU_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos GLM da Zhipu AI",
    website: "https://zhipuai.cn",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["glm-4-plus", "glm-4", "glm-4-flash"],
    pricing: { input: 0, output: 0, currency: "CNY" }
  },
  {
    id: "dashscope",
    name: "Alibaba DashScope (Qwen)",
    baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    apiKeyEnv: "DASHSCOPE_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Qwen da Alibaba Cloud",
    website: "https://dashscope.aliyun.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["qwen-max", "qwen-plus", "qwen-turbo", "qwen2.5-coder-32b-instruct"],
    pricing: { input: 0, output: 0, currency: "CNY" }
  },
  {
    id: "novita",
    name: "Novita AI",
    baseUrl: "https://api.novita.ai/v3/openai",
    apiKeyEnv: "NOVITA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Inferência de modelos open-source com preços acessíveis",
    website: "https://novita.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["meta-llama/llama-3.1-70b-instruct", "deepseek/deepseek-v3"],
    pricing: { input: 0.5, output: 0.5, currency: "USD" }
  },
  {
    id: "minimax",
    name: "MiniMax",
    baseUrl: "https://api.minimax.chat/v1",
    apiKeyEnv: "MINIMAX_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos MiniMax (abab) para texto e agentes",
    website: "https://minimax.io",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["abab6.5s-chat", "abab6.5g-chat"],
    pricing: { input: 0, output: 0, currency: "CNY" }
  },
  {
    id: "upstage",
    name: "Upstage (Solar)",
    baseUrl: "https://api.upstage.ai/v1",
    apiKeyEnv: "UPSTAGE_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Solar da Upstage",
    website: "https://upstage.ai",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["solar-pro", "solar-mini"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "writer",
    name: "Writer (Palmyra)",
    baseUrl: "https://api.writer.com/v1",
    apiKeyEnv: "WRITER_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos Palmyra da Writer para empresas",
    website: "https://writer.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    defaultModels: ["palmyra-x-004", "palmyra-x-003-instruct"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "jina",
    name: "Jina AI",
    baseUrl: "https://api.jina.ai/v1",
    apiKeyEnv: "JINA_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Modelos de embeddings, reranking e raciocínio da Jina",
    website: "https://jina.ai",
    supportsStreaming: true,
    supportsTools: false,
    supportsVision: true,
    defaultModels: ["jina-chat", "jina-embeddings-v3"],
    pricing: { input: 0, output: 0, currency: "USD" }
  },
  {
    id: "modal",
    name: "Modal",
    baseUrl: "https://api.modal.com/v1",
    apiKeyEnv: "MODAL_API_KEY",
    modelsEndpoint: "/models",
    chatEndpoint: "/chat/completions",
    description: "Plataforma serverless para modelos de IA personalizados",
    website: "https://modal.com",
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: true,
    defaultModels: ["llama-3.1-405b", "llama-3.1-70b"],
    pricing: { input: 0.8, output: 0.8, currency: "USD" }
  }
];

export const PROVIDER_ALIASES: Record<string, string> = { grok: "xai", gemini: "google", claude: "anthropic" };
export const canonicalProvider = (id: string): string => PROVIDER_ALIASES[id.toLowerCase()] ?? id.toLowerCase();

export function getProvider(raw: string): AIProvider | undefined {
  const id = canonicalProvider(raw);
  return AI_PROVIDERS.find(p => p.id === id);
}

export function getProviderByEnv(env: string): AIProvider | undefined {
  return AI_PROVIDERS.find(p => p.apiKeyEnv === env);
}

export function listProviders(): AIProvider[] {
  return AI_PROVIDERS;
}

/** Cabeçalhos de autenticação por provedor (Anthropic e Google usam cabeçalhos próprios). */
export function providerAuthHeaders(provider: AIProvider, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (!provider.apiKeyEnv) return headers;
  switch (provider.id) {
    case "anthropic":
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      break;
    case "google":
      headers["x-goog-api-key"] = apiKey;
      break;
    default:
      headers["Authorization"] = `Bearer ${apiKey}`;
  }
  return headers;
}

/** URL de listagem de modelos para validar a chave. */
export function providerModelsUrl(provider: AIProvider, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}${provider.modelsEndpoint}`;
}