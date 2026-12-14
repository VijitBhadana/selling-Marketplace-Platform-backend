import { ValidateBy, ValidationOptions } from 'class-validator';

/**
 * A photo field: a base64 image data URL (resized in the browser / app) or an https link
 * (a stock cover or a Supabase Storage URL). Nothing else — no javascript:, no other schemes.
 */
export const IMAGE_URL_PATTERN = /^(data:image\/(jpeg|jpg|png|webp);base64,|https:\/\/)/;

// A resized photo is a few hundred KB of base64; this matches the cap on certificate and
// avatar photos, so one field can never carry megabytes of junk into the database.
export const MAX_IMAGE_URL_LENGTH = 4_000_000;

/** The value, serialised as JSON, is at most `maxChars` characters (free-form objects). */
export function MaxJsonSize(maxChars: number, options?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'maxJsonSize',
      constraints: [maxChars],
      validator: {
        validate: (value: unknown) => {
          if (value === undefined || value === null) return true;
          try {
            return JSON.stringify(value).length <= maxChars;
          } catch {
            return false;
          }
        },
        defaultMessage: () => `$property is too large (max ${maxChars} characters)`,
      },
    },
    options,
  );
}
