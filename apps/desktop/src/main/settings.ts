import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  AppearanceSettings,
  DEFAULT_APPEARANCE,
  LOCAL_NODE_ID,
  LocalNodeId,
  type ReviewerNodeSettings,
} from "@room/schemas";

/**
 * Reviewer 节点设置（D-07）。
 *
 * 三件事必须成立：
 * 1. **Token 只写不读**：查询只返回 tokenConfigured，永远不把明文回传给 renderer。
 * 2. **Token 不落 SQLite、不进日志**：用 Electron safeStorage 加密后存成 base64 放在设置文件里。
 * 3. safeStorage 不可用（某些 Linux 环境）时**拒绝保存 Token**，不降级成明文。
 */

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export class SettingsError extends Error {
  readonly code: "token_storage_unavailable" | "invalid_settings";
  constructor(code: "token_storage_unavailable" | "invalid_settings", message: string) {
    super(message);
    this.name = "SettingsError";
    this.code = code;
  }
}

interface StoredReviewerNode {
  baseUrl: string;
  profileId: string;
  /** base64(safeStorage 加密后的 token)；null 表示从未配置 */
  tokenCipher: string | null;
}

/** 一个节点在设置文件里的凭据。地址和 Token 一起存，改了地址就要重新填 Token */
interface StoredNode {
  baseUrl: string;
  /** base64(safeStorage 加密后的 token)；null 表示从未配置 */
  tokenCipher: string | null;
}

interface StoredGithub {
  repo: string | null;
  /** base64(safeStorage 加密后的 token)；null = 没有 Token */
  tokenCipher: string | null;
}

interface StoredSettings {
  reviewerNode: StoredReviewerNode | null;
  /** 多节点（ADR-002 / D-22c）：按节点 id 存地址与 Token，Token 只写不读 */
  nodes: Record<string, StoredNode>;
  /**
   * D-40：`<AgentRoom>`（ADR-003 §2a）。和节点配置里的 `homeDir` 是同一个值——
   * 安装时选一次，这里复用，用来推本机节点 Token 的默认位置。只在 main 里用。
   */
  agentRoom: string | null;
  /**
   * C-44 / D-40：每个本机节点 id（`controller-local` / `controller-local-codex`）自己的 Token 文件路径。
   * 只在 main 里用，不经过控制 API，renderer 改不了，也不写日志。
   */
  localAgentServerTokenFiles: Record<string, string>;
  /**
   * C-39 的旧键（单个路径）：只当作 controller-local 的路径读；D-40 读到就迁进
   * `localAgentServerTokenFiles`，不能拿来给 controller-local-codex。
   */
  localAgentServerTokenFile: string | null;
  /** ADR-005 §5 / D-46c：笔记和议题同步到 GitHub 的仓库与 Token（Token 只写不读） */
  github: StoredGithub | null;
  /** C-32：你的显示名、头像、聊天背景。逐字段校验，坏字段只回默认 */
  appearance: AppearanceSettings;
}

/** 旧设置里的 Reviewer 节点自动迁移成这个节点 */
export const LEGACY_NODE_ID = "user-pc";
const NODE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface UpdateReviewerNodeInput {
  baseUrl: string;
  profileId: string;
  /** 不传表示保留原来的 token */
  token?: string | undefined;
}

export class SettingsStore {
  readonly #file: string;
  readonly #safeStorage: SafeStorageLike;
  #data: StoredSettings;

  constructor(file: string, safeStorage: SafeStorageLike) {
    this.#file = file;
    this.#safeStorage = safeStorage;
    this.#data = this.#load();
  }

  #load(): StoredSettings {
    if (!existsSync(this.#file)) return { reviewerNode: null, nodes: {}, agentRoom: null, localAgentServerTokenFiles: {}, localAgentServerTokenFile: null, github: null, appearance: parseAppearance(undefined) };
    try {
      const parsed = JSON.parse(readFileSync(this.#file, "utf8")) as {
        reviewerNode?: unknown;
        nodes?: unknown;
        agentRoom?: unknown;
        localAgentServerTokenFiles?: unknown;
        localAgentServerTokenFile?: unknown;
        github?: unknown;
        appearance?: unknown;
      };
      const reviewerNode = parseReviewerNode(parsed.reviewerNode);
      const nodes = parseNodes(parsed.nodes);
      const base: StoredSettings = {
        reviewerNode,
        nodes,
        agentRoom: parseAgentRoom(parsed.agentRoom),
        localAgentServerTokenFiles: parseLocalTokenFiles(parsed.localAgentServerTokenFiles),
        localAgentServerTokenFile: parseAgentRoom(parsed.localAgentServerTokenFile),
        github: parseGithub(parsed.github),
        appearance: parseAppearance(parsed.appearance),
      };

      // 旧设置文件（没有 nodes 字段）：把原来的 Reviewer 节点迁移成 user-pc。
      // 迁移后单次评审照常能用，多节点也有地方放 Token。
      if (parsed.nodes === undefined && reviewerNode !== null && nodes[LEGACY_NODE_ID] === undefined) {
        const migrated: StoredSettings = {
          ...base,
          nodes: { [LEGACY_NODE_ID]: { baseUrl: reviewerNode.baseUrl, tokenCipher: reviewerNode.tokenCipher } },
        };
        this.#data = migrated;
        try {
          this.#save();
        } catch {
          // 只读目录等情况下迁移写不进去，内存里照样可用
        }
        return migrated;
      }

      return base;
    } catch {
      // 设置文件损坏：当作未配置，不阻止应用启动。坏文件改名留着：下一次保存会把它盖掉，
      // 留着才有机会找回里面的节点地址（Token 是密文，副本里也不是明文）（D-08）
      try {
        const backup = this.#file + ".corrupt-" + new Date().toISOString().replace(/[:.]/g, "-") + ".bak";
        // 改名而不是复制：原位置空出来，下次启动就是「没有设置文件」，不会每开一次多一份副本
        renameSync(this.#file, backup);
        console.warn("[settings] 设置文件读不出来，已当作未配置；原文件另存为 " + backup + "，节点地址和 Token 需要重新填");
      } catch {
        // 连副本都写不了（只读目录）：不影响启动
      }
      return { reviewerNode: null, nodes: {}, agentRoom: null, localAgentServerTokenFiles: {}, localAgentServerTokenFile: null, github: null, appearance: parseAppearance(undefined) };
    }
  }

  #save(): void {
    // 原子写（tmp + rename）：写到一半被杀也不会留下半截 JSON（那样所有节点 Token 都得重填）
    const temp = this.#file + ".tmp";
    writeFileSync(temp, JSON.stringify(this.#data, null, 2), { mode: 0o600 });
    renameSync(temp, this.#file);
  }

  /** 对外形状：不含 token，只告诉调用方「配没配」。 */
  get(): ReviewerNodeSettings | null {
    const node = this.#data.reviewerNode;
    if (node === null) return null;
    // tokenConfigured 用「能不能解密」判断，否则会出现设置页说已配置、审批时又说未配置
    return { baseUrl: node.baseUrl, profileId: node.profileId, tokenConfigured: this.getToken() !== null };
  }

  /** 只有主进程用：解密后的 token。 */
  getToken(): string | null {
    const cipher = this.#data.reviewerNode?.tokenCipher ?? null;
    if (cipher === null) return null;
    try {
      return this.#safeStorage.decryptString(Buffer.from(cipher, "base64"));
    } catch {
      // 换机器 / 系统凭据损坏：清掉密文，让状态和实际一致，用户重新填一次
      const node = this.#data.reviewerNode;
      if (node !== null) {
        this.#data = { ...this.#data, reviewerNode: { ...node, tokenCipher: null } };
        try {
          this.#save();
        } catch {
          // 只读目录等情况下保存失败，不影响本次返回 null
        }
      }
      return null;
    }
  }

  /** D-46c：GitHub 同步的仓库和 Token（Token 只在 main 解密，不进日志）。 */
  getGithub(): { repo: string | null; token: string | null } {
    const stored = this.#data.github;
    if (stored === null) return { repo: null, token: null };
    let token: string | null = null;
    if (stored.tokenCipher !== null) {
      try {
        token = this.#safeStorage.decryptString(Buffer.from(stored.tokenCipher, "base64"));
      } catch {
        // 换机器 / 密文坏了：清掉，让「有没有 Token」和实际一致
        token = null;
        this.#data = { ...this.#data, github: { ...stored, tokenCipher: null } };
        try {
          this.#save();
        } catch {
          // 只读目录等情况下保存失败，不影响本次返回 null
        }
      }
    }
    return { repo: stored.repo, token };
  }

  /** 保存仓库 / Token（token 不传 = 保留原来的）。只写不读：返回值不含 Token */
  setGithub(input: { repo: string | null; token?: string }): { repo: string | null; token: string | null } {
    const previous = this.#data.github;
    let tokenCipher = previous?.tokenCipher ?? null;
    if (input.token !== undefined) {
      if (!this.#safeStorage.isEncryptionAvailable()) {
        throw new SettingsError("token_storage_unavailable", "系统没有可用的加密存储，不能保存 GitHub Token");
      }
      tokenCipher = this.#safeStorage.encryptString(input.token).toString("base64");
    }
    this.#data = { ...this.#data, github: { repo: input.repo, tokenCipher } };
    this.#save();
    return this.getGithub();
  }

  // ---------------------------------------------------------------- 外观（C-32 / D-30a）

  getAppearance(): AppearanceSettings {
    return structuredClone(this.#data.appearance);
  }

  /** 整份替换。写不进磁盘时内存回到原值（不让界面以为保存了），错误里不带路径 */
  setAppearance(next: AppearanceSettings): AppearanceSettings {
    const appearance = AppearanceSettings.parse(next);
    const previous = this.#data;
    this.#data = { ...previous, appearance };
    try {
      this.#save();
    } catch {
      this.#data = previous;
      throw new SettingsError("invalid_settings", "外观设置保存失败，请检查磁盘空间和权限后再试");
    }
    return this.getAppearance();
  }

  updateReviewerNode(input: UpdateReviewerNodeInput): ReviewerNodeSettings {
    const previous = this.#data.reviewerNode;
    let tokenCipher = previous?.tokenCipher ?? null;

    if (input.token !== undefined) {
      if (!this.#safeStorage.isEncryptionAvailable()) {
        throw new SettingsError(
          "token_storage_unavailable",
          "系统提供的加密存储不可用，拒绝以明文保存 Token",
        );
      }
      tokenCipher = this.#safeStorage.encryptString(input.token).toString("base64");
    } else if (previous !== null && previous.baseUrl !== input.baseUrl) {
      // 地址变了又没给新 Token：旧 Token 不能跟着新地址走，清掉等用户重填
      tokenCipher = null;
    }

    this.#data = {
      ...this.#data,
      reviewerNode: { baseUrl: input.baseUrl, profileId: input.profileId, tokenCipher },
      // 单次评审的 Reviewer 节点就是 user-pc，两边保持一致
      nodes: { ...this.#data.nodes, [LEGACY_NODE_ID]: { baseUrl: input.baseUrl, tokenCipher } },
    };
    this.#save();

    return { baseUrl: input.baseUrl, profileId: input.profileId, tokenConfigured: tokenCipher !== null };
  }

  // ---------------------------------------------------------------- 多节点（D-22c）

  /**
   * 主进程用：某个节点解密的地址与 Token。
   * 不经过 IPC，也绝不进日志——renderer 只能拿到 `tokenConfigured`。
   */
  getNode(nodeId: string): { baseUrl: string; token: string } | null {
    const node = this.#data.nodes[nodeId];
    if (node === undefined || node.tokenCipher === null) return null;
    try {
      return {
        baseUrl: node.baseUrl,
        token: this.#safeStorage.decryptString(Buffer.from(node.tokenCipher, "base64")),
      };
    } catch {
      // 换机器 / 系统凭据损坏：清掉这一项的密文，让状态和实际一致
      this.#data = {
        ...this.#data,
        nodes: { ...this.#data.nodes, [nodeId]: { ...node, tokenCipher: null } },
      };
      try {
        this.#save();
      } catch {
        // 只读目录等情况下保存失败，不影响本次返回 null
      }
      return null;
    }
  }

  /**
   * 只读地看一个节点的地址 / Token：解密失败不清密文、不写设置（--self-test 用）。
   * 正常运行时用 getNode()：它会在换机器 / 凭据损坏时清掉密文，让状态和实际一致。
   */
  peekNode(nodeId: string): { baseUrl: string; token: string | null; stored: boolean; undecryptable: boolean } | null {
    const node = this.#data.nodes[nodeId];
    if (node === undefined) return null;
    if (node.tokenCipher === null) return { baseUrl: node.baseUrl, token: null, stored: false, undecryptable: false };
    try {
      return {
        baseUrl: node.baseUrl,
        token: this.#safeStorage.decryptString(Buffer.from(node.tokenCipher, "base64")),
        stored: true,
        undecryptable: false,
      };
    } catch {
      return { baseUrl: node.baseUrl, token: null, stored: true, undecryptable: true };
    }
  }

  /** 这个节点存了 Token 吗，且地址还是同一个（地址变了就要求重新填） */
  hasNodeToken(nodeId: string, baseUrl: string): boolean {
    const node = this.#data.nodes[nodeId];
    if (node === undefined || node.baseUrl !== baseUrl || node.tokenCipher === null) return false;
    try {
      this.#safeStorage.decryptString(Buffer.from(node.tokenCipher, "base64"));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 保存节点地址。token 不传时：地址没变就保留原来的 Token；
   * **地址变了就清空**（旧 Token 不能跟着新地址走），tokenConfigured 变回 false。
   */
  upsertNode(nodeId: string, input: { baseUrl: string; token?: string | undefined }): void {
    const existing = this.#data.nodes[nodeId];
    let tokenCipher = existing?.tokenCipher ?? null;

    if (input.token !== undefined) {
      if (!this.#safeStorage.isEncryptionAvailable()) {
        throw new SettingsError(
          "token_storage_unavailable",
          "系统提供的加密存储不可用，拒绝以明文保存 Token",
        );
      }
      tokenCipher = this.#safeStorage.encryptString(input.token).toString("base64");
    } else if (existing !== undefined && existing.baseUrl !== input.baseUrl) {
      tokenCipher = null;
    }

    const reviewer = this.#data.reviewerNode;
    this.#data = {
      ...this.#data,
      // user-pc 同时就是单次评审的那个节点：地址与 Token 保持同步
      reviewerNode:
        nodeId === LEGACY_NODE_ID && reviewer !== null ? { ...reviewer, baseUrl: input.baseUrl, tokenCipher } : reviewer,
      nodes: { ...this.#data.nodes, [nodeId]: { baseUrl: input.baseUrl, tokenCipher } },
    };
    this.#save();
  }

  /** 把旧设置里的 Reviewer 节点写成 user-pc（幂等） */
  migrateLegacyReviewerNode(): void {
    const reviewer = this.#data.reviewerNode;
    if (reviewer === null || this.#data.nodes[LEGACY_NODE_ID] !== undefined) return;
    this.#data = {
      ...this.#data,
      nodes: {
        ...this.#data.nodes,
        [LEGACY_NODE_ID]: { baseUrl: reviewer.baseUrl, tokenCipher: reviewer.tokenCipher },
      },
    };
    this.#save();
  }

  // ---------------------------------------------------------------- 本机节点（C-44 / D-40）

  /** `<AgentRoom>`（ADR-003 §2a）：推本机节点 Token 的默认位置要用它 */
  getAgentRoom(): string | null {
    return this.#data.agentRoom;
  }

  /**
   * 这个本机节点的 Token 文件路径（C-44）：
   * 1. `localAgentServerTokenFiles[id]`
   * 2. 旧键 `localAgentServerTokenFile`（**只对 controller-local**；读到就写进新表，不再双轨）
   * 3. `<AgentRoom>\node\<秘书>\agent-server.token`（controller-local → deepseek，controller-local-codex → codex）
   *
   * 都没有返回 null——调用方报 not_found，不猜路径（契约 C-44）。
   */
  getLocalTokenFile(nodeId: LocalNodeId): string | null {
    const map = this.#data.localAgentServerTokenFiles;
    const explicit = map[nodeId];
    if (explicit !== undefined) return explicit;

    const legacy = this.#data.localAgentServerTokenFile;
    if (legacy !== null && nodeId === LOCAL_NODE_ID) {
      this.#data = { ...this.#data, localAgentServerTokenFiles: { ...map, [nodeId]: legacy } };
      try {
        this.#save();
      } catch {
        // 只读目录等情况下写不进去，本次照样返回
      }
      return legacy;
    }

    const room = this.#data.agentRoom;
    if (room === null) return null;
    return join(room, "node", nodeId === LOCAL_NODE_ID ? "deepseek" : "codex", "agent-server.token");
  }

  /**
   * 只在 main 里用：写这个本机节点的 Token 文件路径（C-44）。
   * 没有对应的控制 API（renderer 改不了），现在由安装 / 首启推荐配置 / 测试写设置时用。
   * 传 null 清掉这一项，回落到旧键或 `agentRoom` 默认位置。
   */
  setLocalTokenFile(nodeId: LocalNodeId, file: string | null): void {
    const files = { ...this.#data.localAgentServerTokenFiles };
    if (file === null) delete files[nodeId];
    else files[nodeId] = file;
    this.#data = { ...this.#data, localAgentServerTokenFiles: files };
    this.#save();
  }

  /** 只在 main 里用：`<AgentRoom>`（和节点配置的 `homeDir` 同一个值，D-40） */
  setAgentRoom(room: string | null): void {
    this.#data = { ...this.#data, agentRoom: room === null || room.trim() === "" ? null : room.trim() };
    this.#save();
  }
}

function parseReviewerNode(value: unknown): StoredReviewerNode | null {
  if (value === null || typeof value !== "object") return null;
  const node = value as { baseUrl?: unknown; profileId?: unknown; tokenCipher?: unknown };
  if (typeof node.baseUrl !== "string" || typeof node.profileId !== "string") return null;
  return {
    baseUrl: node.baseUrl,
    profileId: node.profileId,
    tokenCipher: typeof node.tokenCipher === "string" ? node.tokenCipher : null,
  };
}

function parseNodes(value: unknown): Record<string, StoredNode> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const nodes: Record<string, StoredNode> = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!NODE_ID_PATTERN.test(id)) continue;
    if (entry === null || typeof entry !== "object") continue;
    const node = entry as { baseUrl?: unknown; tokenCipher?: unknown };
    if (typeof node.baseUrl !== "string") continue;
    nodes[id] = {
      baseUrl: node.baseUrl,
      tokenCipher: typeof node.tokenCipher === "string" ? node.tokenCipher : null,
    };
  }
  return nodes;
}

/** 逐字段校验：一个字段坏了只把它回到默认，不牵连别的字段，更不牵连节点和 Token */
function parseAppearance(value: unknown): AppearanceSettings {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const name = AppearanceSettings.shape.userDisplayName.safeParse(record.userDisplayName);
  const avatar = AppearanceSettings.shape.userAvatarRef.safeParse(record.userAvatarRef);
  const background = AppearanceSettings.shape.chatBackground.safeParse(record.chatBackground);
  return {
    userDisplayName: name.success ? name.data : DEFAULT_APPEARANCE.userDisplayName,
    userAvatarRef: avatar.success ? avatar.data : DEFAULT_APPEARANCE.userAvatarRef,
    chatBackground: background.success ? background.data : { ...DEFAULT_APPEARANCE.chatBackground },
  };
}

/** `agentRoom` / 旧键 `localAgentServerTokenFile`：去掉空白，空串等于没配 */
function parseGithub(value: unknown): StoredGithub | null {
  if (value === null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    repo: typeof record.repo === "string" ? record.repo : null,
    tokenCipher: typeof record.tokenCipher === "string" ? record.tokenCipher : null,
  };
}

function parseAgentRoom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** `localAgentServerTokenFiles`：只认白名单里的 id（C-44），值必须是非空字符串 */
function parseLocalTokenFiles(value: unknown): Record<string, string> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const files: Record<string, string> = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!LocalNodeId.safeParse(id).success) continue;
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (trimmed !== "") files[id] = trimmed;
  }
  return files;
}
