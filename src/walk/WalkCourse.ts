import type { CourseSection } from '../config/walkConfig';
import { WALK_CONFIG } from '../config/walkConfig';

const HEADING_STEP = 0.16;
const DEFAULT_GAP = 0.2;
const LEVEL_RADIUS = 1.2;

export interface PlatformPlan {
  readonly section: string;
  readonly label: string;
  readonly radius: number;
  /** Empty space before this platform. */
  readonly gap: number;
  /** Height change on entry. */
  readonly rise: number;
  /** Degrees; positive climbs along the course. */
  readonly slope: number;
}

export interface CourseSettings {
  readonly platformScale: number;
  readonly gapScale: number;
  readonly riseScale: number;
  /** Extra climb of equal levels at the end of the course. */
  readonly levels: number;
  readonly levelRise: number;
}

export interface PlacedPlatform extends PlatformPlan {
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** Top height at the platform centre. */
  readonly top: number;
}

function describe(section: CourseSection, index: number, settings: CourseSettings): PlatformPlan {
  const gap = section.gaps?.[index];
  const rise = section.rises?.[index];
  const slope = section.slopes?.[index];
  const scaledGap = (gap ?? DEFAULT_GAP) * (gap === undefined ? 1 : settings.gapScale);
  const scaledRise = (rise ?? 0) * (section.id === 'levels' ? 1 : settings.riseScale);
  const detail =
    slope !== undefined
      ? `${slope}°`
      : rise !== undefined
        ? `${scaledRise > 0 ? '+' : ''}${scaledRise.toFixed(2)} m`
        : `${scaledGap.toFixed(2)} m gap`;
  return {
    section: section.id,
    label: `${section.label}${section.id === 'levels' ? ` ${index + 1}` : ''} ${detail}`,
    radius: section.radius * settings.platformScale,
    gap: scaledGap,
    rise: scaledRise,
    slope: slope === undefined ? 0 : slope * (index % 2 === 0 ? 1 : -1)
  };
}

/** One more obstacle section: a staircase of equal levels. */
function levelSection({ levels, levelRise }: CourseSettings): CourseSection {
  return {
    id: 'levels',
    label: 'Level',
    radius: LEVEL_RADIUS,
    rises: Array.from({ length: Math.round(levels) }, () => levelRise)
  };
}

export function planCourse(settings: CourseSettings): readonly PlatformPlan[] {
  const { start } = WALK_CONFIG.course;
  const sections = [...WALK_CONFIG.course.sections, levelSection(settings)];
  return [
    {
      section: 'start',
      label: 'Start',
      radius: start.radius * settings.platformScale,
      gap: 0,
      rise: 0,
      slope: 0
    },
    ...sections.flatMap((section) =>
      (section.gaps ?? section.rises ?? section.slopes ?? []).map((_, index) =>
        describe(section, index, settings)
      )
    )
  ];
}

/** Walks the plan forward, placing each platform by the real reach of its top. */
export class CourseLayout {
  private readonly placed: PlacedPlatform[] = [];
  private edgeX = 0;
  private edgeZ = 0;
  private edgeHeight = WALK_CONFIG.course.start.top;
  private heading = 0;

  /** Height the next platform needs at its centre, given its backward reach. */
  public next(plan: PlatformPlan, back: number): PlacedPlatform {
    const climb = Math.tan((plan.slope * Math.PI) / 180);
    const distance = plan.gap + back;
    const platform: PlacedPlatform = {
      ...plan,
      index: this.placed.length,
      x: this.edgeX + Math.sin(this.heading) * distance,
      z: this.edgeZ + Math.cos(this.heading) * distance,
      heading: this.heading,
      top: this.edgeHeight + plan.rise + climb * back
    };
    this.placed.push(platform);
    return platform;
  }

  /** Record how far the placed platform reaches before the next one starts. */
  public leave(platform: PlacedPlatform, front: number): void {
    this.heading += HEADING_STEP;
    const climb = Math.tan((platform.slope * Math.PI) / 180);
    this.edgeX = platform.x + Math.sin(this.heading) * front;
    this.edgeZ = platform.z + Math.cos(this.heading) * front;
    this.edgeHeight = platform.top + climb * front;
  }
}
