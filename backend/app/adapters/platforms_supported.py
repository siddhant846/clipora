from app.adapters.base import BasePlatformAdapter


class YouTubeAdapter(BasePlatformAdapter):
    id = "youtube"
    name = "YouTube"
    status = "supported"
    description = "Public videos and Shorts in up to 4K resolution with audio and clip trimming."
    supports_trim = True
    supports_audio = True
    domains = ("youtube.com", "youtu.be", "youtube-nocookie.com", "m.youtube.com")


class VimeoAdapter(BasePlatformAdapter):
    id = "vimeo"
    name = "Vimeo"
    status = "supported"
    description = "Public Vimeo videos with HD/4K quality selection, audio extraction, and trimming."
    supports_trim = True
    supports_audio = True
    domains = ("vimeo.com", "player.vimeo.com")


class DailymotionAdapter(BasePlatformAdapter):
    id = "dailymotion"
    name = "Dailymotion"
    status = "supported"
    description = "Public Dailymotion videos with multi-quality MP4 downloads and audio extraction."
    supports_trim = True
    supports_audio = True
    domains = ("dailymotion.com", "dai.ly")


class RedditAdapter(BasePlatformAdapter):
    id = "reddit"
    name = "Reddit"
    status = "supported"
    description = "Public Reddit-hosted videos with automatic video and audio stream merging."
    supports_trim = True
    supports_audio = True
    domains = ("reddit.com", "v.redd.it", "redd.it", "old.reddit.com")


class TwitterAdapter(BasePlatformAdapter):
    id = "twitter"
    name = "X (Twitter)"
    status = "supported"
    description = "Public video posts from X/Twitter in MP4 format with clip trimming."
    supports_trim = True
    supports_audio = True
    domains = ("twitter.com", "x.com", "mobile.twitter.com", "t.co")

