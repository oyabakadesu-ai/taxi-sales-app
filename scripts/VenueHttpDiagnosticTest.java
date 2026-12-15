package jp.co.tsubame.taxi;

import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.net.ConnectException;
import javax.net.ssl.SSLException;

public final class VenueHttpDiagnosticTest {
  private static void expect(String expected, String actual, String label) {
    if (!expected.equals(actual)) throw new AssertionError(label + ": expected " + expected + ", got " + actual);
  }
  private static void check(boolean condition, String label) {
    if (!condition) throw new AssertionError(label);
  }
  public static void main(String[] args) {
    expect("HTTP_403", VenueHttpDiagnostic.httpState(403), "403 must be distinct");
    expect("HTTP_429", VenueHttpDiagnostic.httpState(429), "429 must be distinct");
    expect("HTTP_200", VenueHttpDiagnostic.httpState(200), "200 state");
    expect("HTTP_OTHER_STATUS", VenueHttpDiagnostic.httpState(503), "other HTTP status");

    expect("TIMEOUT", VenueHttpDiagnostic.networkErrorType(new SocketTimeoutException("timeout")), "timeout");
    expect("DNS", VenueHttpDiagnostic.networkErrorType(new UnknownHostException("dns")), "DNS");
    expect("TLS", VenueHttpDiagnostic.networkErrorType(new SSLException("TLS")), "TLS");
    expect("CONNECTION", VenueHttpDiagnostic.networkErrorType(new ConnectException("refused")), "connection");
    expect("TIMEOUT", VenueHttpDiagnostic.networkErrorType(new RuntimeException("wrapped", new SocketTimeoutException())), "nested timeout");

    String safeUrl = VenueHttpDiagnostic.safeUrl("https://user:pass@example.test/event?id=123&token=secret#private");
    expect("https://example.test/event", safeUrl, "URL credentials/query/fragment must be removed");
    expect("", VenueHttpDiagnostic.safeUrl("javascript:alert(1)"), "unsafe URL scheme must be rejected");

    String safeText = VenueHttpDiagnostic.safeText(
        "<script>captcha secret@example.test</script><p>Call 090-1234-5678 or test@example.com https://example.test/?token=x</p>", 300);
    check(!safeText.contains("secret@example.test") && !safeText.contains("test@example.com"), "email must be redacted");
    check(!safeText.contains("090-1234-5678"), "phone must be redacted");
    check(!safeText.contains("https://") && !safeText.contains("captcha"), "URL and script content must be excluded");
    expect("abc", VenueHttpDiagnostic.safeText("abc", 2).substring(0, 2), "bounded text prefix");
    check(VenueHttpDiagnostic.safeText("012345", 3).length() == 3, "excerpt length cap");

    System.out.println("VenueHttpDiagnostic Java regression tests passed");
  }
}
