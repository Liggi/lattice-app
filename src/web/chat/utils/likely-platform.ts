export type LikelyPlatform = 'ios' | 'android' | 'desktop' | 'unknown'

/**
 * What this page's browser probably runs on, coarse enough to log. A guess for
 * diagnostics only, so it says 'unknown' unless the browser's description of
 * itself and `navigator.platform` agree: a test browser posing as an iPhone
 * changes only the first.
 */
export function likelyPlatform(
  { userAgent, platform, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> = navigator,
): LikelyPlatform {
  const both = (description: RegExp, system: RegExp) => description.test(userAgent) && system.test(platform)
  if (both(/\((iPhone|iPad|iPod)/, /^(iPhone|iPad|iPod)/)) return 'ios'
  if (both(/\((Linux; )?Android/, /^(Linux|Android)/)) return 'android'
  if (both(/\(Windows NT/, /^Win/)) return 'desktop'
  // With touch, a "Mac" can be an iPad, and "Linux" an Android phone asked for a desktop site.
  if (both(/\(Macintosh/, /^Mac/) || both(/\(X11/, /^Linux/)) return maxTouchPoints === 0 ? 'desktop' : 'unknown'
  return 'unknown'
}
