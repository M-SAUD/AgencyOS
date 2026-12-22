import { Link } from "react-router-dom";
import { CircleHelp, LogOut, X, type LucideIcon } from "lucide-react";
import { useStudioBrand } from "../lib/studio-brand";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";
export type StudioNavigationItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
  href?: string;
};
type Props = {
  navigation: StudioNavigationItem[];
  activeView: string;
  organizations: { id: string; name: string }[];
  selectedOrganizationId: string;
  showOrganizationPicker: boolean;
  actorName: string;
  actorInitials: string;
  actorRole: string;
  avatarUrl?: string | null;
  onSelectView: (view: string) => void;
  onSelectOrganization: (id: string) => void;
  onOpenReleaseNotes: () => void;
  onSignOut: () => void;
};
const groupFor = (id: string) =>
  ["agreements", "invoices", "products"].includes(id)
    ? "Billing"
    : [
          "reports",
          "automation",
          "templates",
          "settings",
          "company",
          "profile",
          "studio-teams",
          "marketing-leads",
        ].includes(id)
      ? "Manage"
      : "Workspace";
export function StudioSidebar(p: Props) {
  const { isMobile, setOpenMobile } = useSidebar();
  const brand = useStudioBrand();
  return (
    <Sidebar collapsible="icon" className="studio-sidebar">
      <SidebarHeader className="studio-sidebar-header">
        <div className="studio-sidebar-brand brand-lockup">
          {brand.logoPath && <img src={brand.logoPath} alt="" />}
          <strong>{brand.name}</strong>
          <button
            className="studio-sidebar-close"
            type="button"
            onClick={() => setOpenMobile(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
      </SidebarHeader>
      <SidebarContent className="studio-sidebar-content">
        {p.showOrganizationPicker && p.organizations.length > 0 && (
          <div className="studio-sidebar-org">
            <label htmlFor="org-picker">Client workspace</label>
            <select
              id="org-picker"
              value={p.selectedOrganizationId}
              onChange={(e) => p.onSelectOrganization(e.target.value)}
            >
              {p.organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {["Workspace", "Billing", "Manage"].map((group) => {
          const items = p.navigation.filter((i) => groupFor(i.id) === group);
          return items.length ? (
            <SidebarGroup className="studio-sidebar-group" key={group}>
              <SidebarGroupLabel>{group}</SidebarGroupLabel>
              <nav aria-label={`${group} navigation`}>
                <SidebarMenu>
                  {items.map((i) => (
                    <SidebarMenuItem key={i.id}>
                      <SidebarMenuButton
                        asChild
                        isActive={p.activeView === i.id}
                        tooltip={i.label}
                        className="studio-nav-button"
                      >
                        <Link
                          to={i.href ?? `/app/${i.id}`}
                          aria-current={
                            p.activeView === i.id ? "page" : undefined
                          }
                          aria-label={i.label}
                          onClick={() => {
                            if (isMobile) setOpenMobile(false);
                          }}
                        >
                          <i.icon size={17} strokeWidth={1.7} />
                          <span>{i.label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {i.badge && (
                        <SidebarMenuBadge>{i.badge}</SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </nav>
            </SidebarGroup>
          ) : null;
        })}
      </SidebarContent>
      <SidebarFooter className="studio-sidebar-footer">
        <button className="studio-footer-action" onClick={p.onOpenReleaseNotes}>
          <CircleHelp size={17} />
          <span>Workspace help</span>
        </button>
        <div className="studio-profile-card">
          <Link to="/app/profile" className="avatar" aria-label="My profile">
            {p.avatarUrl ? <img src={p.avatarUrl} alt="" /> : p.actorInitials}
          </Link>
          <Link to="/app/profile" className="studio-profile-copy">
            <strong>{p.actorName}</strong>
            <small>{p.actorRole}</small>
          </Link>
          <button
            className="studio-signout"
            onClick={p.onSignOut}
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
