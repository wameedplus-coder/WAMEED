
import {
  Activity,
  BarChart3,
  Building2,
  DoorOpen,
  CreditCard,
  FileText,
  Home,
  Users,
  Wrench,
  Zap,
} from "lucide-react";

export type CanRead = (resource: string) => boolean;

export const workspaceGroups = [
  {
    id: "home",
    label: "Home",
    icon: Home,
    tabs: [
      { path: "/", label: "Home", icon: Home, resource: "dashboard" },
    ],
    matches: ["/"],
  },
  {
    id: "properties",
    label: "Properties",
    icon: Building2,
    tabs: [
      {
        path: "/properties",
        label: "Properties",
        icon: Building2,
        resource: "properties",
      },
    ],
    matches: ["/properties"],
  },
  {
    id: "units",
    label: "Units",
    icon: DoorOpen,
    tabs: [
      {
        path: "/units",
        label: "Units",
        icon: DoorOpen,
        resource: "properties",
      },
    ],
    matches: ["/units"],
  },
  {
    id: "leasing",
    label: "Leasing",
    icon: FileText,
    tabs: [
      { path: "/tenants", label: "Tenants", icon: Users, resource: "tenants" },
      {
        path: "/contracts",
        label: "Contracts",
        icon: FileText,
        resource: "contracts",
      },
    ],
    matches: ["/tenants", "/contracts"],
  },
  {
    id: "finance",
    label: "Finance",
    icon: CreditCard,
    tabs: [
      {
        path: "/payments",
        label: "Collections & expenses",
        icon: CreditCard,
        resource: "payments",
      },
    ],
    matches: ["/payments"],
  },
  {
    id: "maintenance",
    label: "Maintenance",
    icon: Wrench,
    tabs: [
      {
        path: "/maintenance",
        label: "Maintenance",
        icon: Wrench,
        resource: "maintenance",
      },
    ],
    matches: ["/maintenance"],
  },
  {
    id: "meters",
    label: "Meters",
    icon: Zap,
    tabs: [
      {
        path: "/calculation",
        label: "Meters",
        icon: Zap,
        resource: "meters",
      },
    ],
    matches: ["/calculation"],
  },
  {
    id: "reports",
    label: "Reports",
    icon: BarChart3,
    tabs: [
      {
        path: "/reports",
        label: "Reports",
        icon: BarChart3,
        resource: "dashboard",
      },
      {
        path: "/reports/activity",
        label: "Activity log",
        icon: Activity,
        resource: "dashboard",
      },
    ],
    matches: ["/reports"],
  },
];

export const matchesPath = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(prefix + "/");

export function visibleGroups(can: CanRead) {
  return workspaceGroups
    .map((group) => ({
      ...group,
      tabs: group.tabs.filter((tab) =>
        tab.path === "/reports/activity"
          ? [
              "properties",
              "units",
              "tenants",
              "contracts",
              "payments",
              "expenses",
              "maintenance",
              "meters",
            ].some((resource) => can(resource))
          : tab.path === "/payments"
            ? can("payments") || can("expenses")
            : can(tab.resource),
      ),
    }))
    .filter((group) => group.tabs.length > 0);
}
