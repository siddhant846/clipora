from app.adapters.base import BasePlatformAdapter


class TikTokAdapter(BasePlatformAdapter):
    id = "tiktok"
    name = "TikTok"
    status = "limited"
    description = "Public TikTok videos. Availability depends on regional access and rate limits."
    supports_trim = True
    supports_audio = True
    notes = "Private or region-restricted TikTok videos cannot be downloaded."
    domains = ("tiktok.com", "vm.tiktok.com", "vt.tiktok.com")


class InstagramAdapter(BasePlatformAdapter):
    id = "instagram"
    name = "Instagram"
    status = "limited"
    description = "Public Reels and video posts. Login-walled or private accounts are not supported."
    supports_trim = True
    supports_audio = True
    notes = "Instagram frequently requires authentication for certain posts."
    domains = ("instagram.com", "instagr.am")


class FacebookAdapter(BasePlatformAdapter):
    id = "facebook"
    name = "Facebook"
    status = "limited"
    description = "Public Facebook videos and Reels. Private or group-only videos are unsupported."
    supports_trim = True
    supports_audio = True
    notes = "Only publicly accessible Facebook Watch and Reel links are supported."
    domains = ("facebook.com", "fb.watch", "fb.com", "m.facebook.com")


class PinterestAdapter(BasePlatformAdapter):
    id = "pinterest"
    name = "Pinterest"
    status = "limited"
    description = "Public Pinterest video Pins. Image-only Pins cannot be downloaded as video."
    supports_trim = True
    supports_audio = True
    notes = "Only public video Pins are supported."
    domains = ("pinterest.com", "pin.it")


class LinkedInAdapter(BasePlatformAdapter):
    id = "linkedin"
    name = "LinkedIn"
    status = "coming_soon"
    description = "LinkedIn video extraction is currently unavailable due to authentication walls."
    supports_trim = False
    supports_audio = False
    notes = "LinkedIn restricts unauthenticated media access."
    domains = ("linkedin.com", "lnkd.in")


class SnapchatAdapter(BasePlatformAdapter):
    id = "snapchat"
    name = "Snapchat"
    status = "coming_soon"
    description = "Snapchat Spotlight & Stories are currently unavailable due to access restrictions."
    supports_trim = False
    supports_audio = False
    notes = "Snapchat content is ephemeral and restricted."
    domains = ("snapchat.com", "t.snapchat.com")


class GenericAdapter(BasePlatformAdapter):
    id = "generic"
    name = "Direct / Other"
    status = "limited"
    description = "Publicly accessible direct video URLs and compatible open media pages."
    supports_trim = True
    supports_audio = True
    domains = ()

