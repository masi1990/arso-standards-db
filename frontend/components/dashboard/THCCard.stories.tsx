import type { Meta, StoryObj } from "@storybook/react";

import { THCCard, THCCardSkeleton } from "./THCCard";

const meta: Meta<typeof THCCard> = {
  title: "Dashboard/THCCard",
  component: THCCard,
  parameters: {
    docs: {
      description: {
        component:
          "A reusable THC card used in the dashboard filter grid. Supports selected state, hover/transition styles, and an accessible button mode when `onClick` is provided.",
      },
    },
  },
  argTypes: {
    color: {
      description: 'Tailwind background class (e.g., "bg-rose-500")',
      control: { type: "text" },
    },
    selected: { control: { type: "boolean" } },
    onClick: { action: "clicked" },
  },
  args: {
    code: "THC 02",
    name: "Technical Harmonization Committee – Sample",
    color: "bg-rose-500",
    count: 128,
    selected: false,
  },
};

export default meta;
type Story = StoryObj<typeof THCCard>;

export const Default: Story = {};

export const Selected: Story = {
  args: { selected: true },
};

export const Clickable: Story = {
  args: { onClick: () => {} },
};

export const Skeleton: StoryObj = {
  render: () => (
    <div style={{ maxWidth: 420 }}>
      <THCCardSkeleton />
    </div>
  ),
};

