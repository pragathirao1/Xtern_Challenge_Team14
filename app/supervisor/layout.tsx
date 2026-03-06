// Supervisor section layout.
// Navigation is handled by the role-aware SidebarNav in AppShell.
// This layout is just a transparent passthrough.
export default function SupervisorLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
