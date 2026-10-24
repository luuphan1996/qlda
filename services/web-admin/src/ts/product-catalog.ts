export type RoleKey =
  | "department-leadership"
  | "project-admin"
  | "project-manager"
  | "project-leader"
  | "project-support";

export type CapabilityState = "full" | "scoped" | "none";

export interface ProjectSection {
  key: string;
  group: "overview" | "execution" | "resources" | "more";
  label: string;
  icon: string;
  panelId: string;
  roles?: RoleKey[];
}

export interface CapabilitiesResponse {
  version: string;
  roleKey: RoleKey;
  scopeMode: "all" | "assigned";
  permissions: string[];
  domains: Record<string, { state: CapabilityState; projectScoped: boolean }>;
}

export const PRODUCT_SECTION_COUNT = 13;

export function assertProductSections(sections: ProjectSection[]): void {
  if (sections.length !== PRODUCT_SECTION_COUNT) {
    throw new Error(`Product catalog must contain ${PRODUCT_SECTION_COUNT} project sections.`);
  }
  const keys = new Set(sections.map((section) => section.key));
  if (keys.size !== sections.length) throw new Error("Product catalog contains duplicate project section keys.");
}
