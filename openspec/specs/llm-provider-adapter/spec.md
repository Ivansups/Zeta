## ADDED Requirements

### Requirement: Configurable LLM Provider Selection
The backend SHALL support selecting between `openai_compatible` (including OpenAI and OpenRouter via `LLM_BASE_URL`) and `gigachat` providers via application settings.

#### Scenario: OpenAI-compatible provider initialization
- **WHEN** `llm_provider` is `"openai_compatible"` and `llm_api_key` is configured
- **THEN** `LangChainLLMClient.from_settings` creates a `ChatOpenAI` client using `llm_api_key`, `llm_base_url`, and `llm_model`

#### Scenario: GigaChat provider initialization
- **WHEN** `llm_provider` is `"gigachat"` and `gigachat_credentials` is configured
- **THEN** `LangChainLLMClient.from_settings` creates a `GigaChat` client using `gigachat_credentials`, `gigachat_scope`, and `gigachat_verify_ssl_certs`

#### Scenario: Missing provider credentials
- **WHEN** the selected provider's credentials are missing or blank
- **THEN** `LangChainLLMClient.from_settings` raises `ValueError`

### Requirement: Structured Output Across Providers
`LangChainLLMClient.complete_structured` SHALL return a validated instance of the requested Pydantic `schema` for both `openai_compatible` and `gigachat` providers.

#### Scenario: Structured output on provider without strict JSON schema support
- **WHEN** `complete_structured` is called on a `gigachat` client (or a model that does not support `strict=True`)
- **THEN** the client uses compatible `with_structured_output` binding and returns a validated `schema` instance
