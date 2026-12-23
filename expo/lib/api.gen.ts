// lovable-skill: expo-backend-api@14. Generated from src/routes/api/public/ by `bun run gen:api`; do not edit.
import { api, setTokenProvider } from "./lovable-api";
import { getAccessToken } from "./api-auth";

export { ApiError } from "./lovable-api";

setTokenProvider(getAccessToken);

// An enum value in a response that this build was not generated with reaches screens as this literal.
export const UNKNOWN_ENUM_VALUE = "__unknown__";

interface EnumShape {
  enum?: unknown[];
  props?: Record<string, EnumShape>;
  items?: EnumShape;
  anyOf?: Record<string, EnumShape>;
}

function _knownEnums(value: unknown, shape: EnumShape): unknown {
  if (shape.enum) return shape.enum.includes(value) ? value : UNKNOWN_ENUM_VALUE;
  if (shape.anyOf) {
    const branch = shape.anyOf[value === null ? "null" : Array.isArray(value) ? "array" : typeof value];
    return branch ? _knownEnums(value, branch) : value;
  }
  if (Array.isArray(value)) {
    const items = shape.items;
    return items ? value.map((item) => _knownEnums(item, items)) : value;
  }
  if (value !== null && typeof value === "object" && shape.props) {
    const record = value as Record<string, unknown>;
    for (const [key, prop] of Object.entries(shape.props)) {
      if (Object.prototype.hasOwnProperty.call(record, key)) record[key] = _knownEnums(record[key], prop);
    }
  }
  return value;
}

export interface DeleteAccountOutput {
  deleted: boolean;
}
/** Deletes the signed-in user's synced conversations and then their account. */
export function deleteAccount(): Promise<DeleteAccountOutput> {
  return api.delete<DeleteAccountOutput>(`/api/public/account`);
}

export interface ListConversationsInput {
  offset?: number;
}
export interface ListConversationsOutput {
  conversations: {
    id: string;
    title: string;
    createdAt: number;
    updatedAt: number;
    /**
     * @maxItems 2000
     */
    messages: {
      id: string;
      role: "user" | "assistant" | "__unknown__";
      content: string;
      status: "complete" | "failed" | "__unknown__";
      createdAt: number;
    }[];
  }[];
  nextOffset: number | null;
}
/** One page of the signed-in user's conversations with their messages, newest first. */
export function listConversations(input: ListConversationsInput = {}): Promise<ListConversationsOutput> {
  return api.get<ListConversationsOutput>(`/api/public/conversations` + "?input=" + encodeURIComponent(JSON.stringify(input))).then((data) => _knownEnums(data, {"props":{"conversations":{"items":{"props":{"messages":{"items":{"props":{"role":{"enum":["user","assistant"]},"status":{"enum":["complete","failed"]}}}}}}}}}) as ListConversationsOutput);
}

export interface SaveConversationInput {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /**
   * @maxItems 2000
   */
  messages: {
    id: string;
    role: "user" | "assistant";
    content: string;
    status: "complete" | "failed";
    createdAt: number;
  }[];
}
export interface SaveConversationOutput {
  saved: boolean;
  updatedAt: number;
}
/** Stores one conversation and its messages for the signed-in user; a newer stored copy is kept. */
export function saveConversation(input: SaveConversationInput): Promise<SaveConversationOutput> {
  const { id, ...rest } = input;
  return api.put<SaveConversationOutput>(`/api/public/conversations/${encodeURIComponent(String(id))}`, rest);
}
