package jp.co.tsubame.taxi;

import java.net.URL;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.ConnectException;
import javax.net.ssl.SSLException;

/** Pure-Java, privacy-safe classification helpers for official venue HTTP diagnostics. */
final class VenueHttpDiagnostic {
  private VenueHttpDiagnostic() {}

  static String httpState(int status) {
    if (status == 403) return "HTTP_403";
    if (status == 429) return "HTTP_429";
    if (status >= 200 && status < 300) return "HTTP_200";
    return "HTTP_OTHER_STATUS";
  }

  static String networkErrorType(Throwable error) {
    Throwable current = error;
    while (current != null) {
      if (current instanceof SocketTimeoutException) return "TIMEOUT";
      if (current instanceof UnknownHostException) return "DNS";
      if (current instanceof SSLException) return "TLS";
      if (current instanceof ConnectException) return "CONNECTION";
      current = current.getCause();
    }
    return "NETWORK";
  }

  /** Strip credentials, query values and fragments; diagnostics need only the route. */
  static String safeUrl(String value) {
    try {
      URL url = new URL(value);
      if (!"https".equalsIgnoreCase(url.getProtocol()) && !"http".equalsIgnoreCase(url.getProtocol())) return "";
      return url.getProtocol() + "://" + url.getHost() + url.getPath();
    } catch (Exception ignored) {
      return "";
    }
  }

  static String safeText(String value, int limit) {
    if (value == null) return "";
    String text = value
        .replaceAll("(?is)<script\\b.*?</script>|<style\\b.*?</style>", " ")
        .replaceAll("(?s)<[^>]+>", " ")
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replaceAll("[\\w.+-]+@[\\w.-]+\\.[A-Za-z]{2,}", "[email]")
        .replaceAll("(?<!\\d)(?:\\+81[- ]?)?0\\d{1,4}[- ]?\\d{1,4}[- ]?\\d{3,4}(?!\\d)", "[phone]")
        .replaceAll("https?://\\S+", "[url]")
        .replaceAll("\\s+", " ")
        .trim();
    int max = limit > 0 ? limit : 240;
    return text.length() > max ? text.substring(0, max) : text;
  }
}
