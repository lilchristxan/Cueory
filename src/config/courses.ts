export interface Course {
  id: string;
  title: string;
  status: 'available' | 'coming-soon';
  description: string;
  href?: string;
  /** A planned course whose built structure is open as an honest preview at `href` (Christian, 2026-11-30): lessons and practice still say coming soon there. */
  preview?: boolean;
}

export const courses: readonly Course[] = [
  {
    id: 'med-surg-1',
    title: 'Med-Surg I',
    status: 'available',
    description: 'Foundations of adult medical-surgical nursing, fluids, and body systems.',
    href: '/learn',
  },
  {
    id: 'med-surg-2',
    title: 'Med-Surg II',
    status: 'coming-soon',
    description: 'Complex multisystem adult and geriatric clinical care.',
  },
  {
    id: 'mental-health',
    title: 'Mental Health',
    status: 'coming-soon',
    description: 'Psychiatric-mental health nursing principles, assessment, and care.',
  },
  {
    id: 'med-math',
    title: 'Med Math',
    status: 'coming-soon',
    description: 'Dosage calculations, conversions, and IV infusion rates.',
    href: '/learn/math',
    preview: true,
  },
] as const;

export interface RoadmapItem {
  id: string;
  title: string;
  description: string;
}

export const roadmap: readonly RoadmapItem[] = [
  {
    id: 'notebook',
    title: 'Clinical notebook',
    description: 'Personal study notes, bookmarking, and concept sheets.',
  },
  {
    id: 'name-it-quiz',
    title: 'Name-it quiz',
    description: 'Rapid identification practice for terms and anatomy landmarks.',
  },
  {
    id: 'label-it-lab',
    title: 'Label-it from the lab',
    description: 'Structure labeling directly based on 3D anatomy models.',
  },
] as const;
