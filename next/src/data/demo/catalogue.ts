
import type { LearningResource, Programme } from '../models';

/**
 * Academic catalogue data.
 *
 * These collections are intentionally empty.
 * Programmes, academic levels, subjects, units, topics and resources
 * will be created and managed through the authorised catalogue workflows.
 *
 * Do not add assumed or pre-filled academic content here.
 */

// Programme records available to the application.
export const programmes: Programme[] = [];

// Published learning resources available to students.
export const resources: LearningResource[] = [];

// Subjects are populated from the academic catalogue.
// The key is the programme ID and the value is its configured subjects.
export const subjectsByProgramme: Record<string, string[]> = {};
