export const sensitivityLabels = {
  unassign: "Unassigned",
  low: "Low",
  medium: "Medium",
  high: "High",
} as const;

export type Sensitivity = keyof typeof sensitivityLabels;

export const sensitivityOptions = Object.entries(sensitivityLabels).map(([value, label]) => ({
  value,
  label,
}));
