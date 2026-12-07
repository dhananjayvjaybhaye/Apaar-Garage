export interface WorkspaceLink {
  label: string;
  detail?: string;
  path: string;
}

export interface WorkspaceNotification extends WorkspaceLink {
  id: string;
  at: string;
  urgent: boolean;
}
