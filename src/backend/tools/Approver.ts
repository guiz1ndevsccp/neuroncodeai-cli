export interface ApprovalRequest {
  tool: string;
  summary: string;
  risk: "write" | "command" | "destructive";
}
export interface Approver {
  approve(req: ApprovalRequest): Promise<boolean>;
}
export const denyAll: Approver = { approve: async () => false };
export const approveAll: Approver = { approve: async () => true };
