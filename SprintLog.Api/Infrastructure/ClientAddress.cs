using System.Net;
using System.Net.Sockets;

namespace SprintLog.Api.Infrastructure;

/// <summary>
/// Adresse, nach der die Rate Limits zählen. Vor der App stehen bei Render mehrere Proxys (Cloudflare und ein interner):
/// Der letzte Eintrag in X-Forwarded-For gehört einem davon, alle Nutzer hätten sich ein Limit geteilt. Den ersten Eintrag
/// kann jeder selbst mitschicken und das Limit so umgehen. CF-Connecting-IP setzt Cloudflare; Anfragen, die den Header schon
/// mitbringen, weist es ab (siehe github.com/johnbeynon/header-test).
/// </summary>
public static class ClientAddress
{
    public const string EdgeHeader = "CF-Connecting-IP";
    /// <summary>Setzt Render in jedem Service auf "true". Woanders steht kein Cloudflare davor, der Header wäre dort frei wählbar.</summary>
    public const string RenderSetting = "RENDER";

    public static string RateLimitKey(HttpContext http)
    {
        var onRender = http.RequestServices.GetRequiredService<IConfiguration>().GetValue(RenderSetting, false);
        var values = http.Request.Headers[EdgeHeader];
        var address = onRender && values.Count == 1 && IPAddress.TryParse(values[0], out var edge) ? edge : http.Connection.RemoteIpAddress;
        return address is null ? "unknown" : Key(address);
    }

    /// <summary>IPv6: Ein Anschluss bekommt ein ganzes /64 und könnte sonst für jeden Versuch eine neue Adresse nehmen.</summary>
    private static string Key(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        return address.AddressFamily == AddressFamily.InterNetworkV6
            ? Convert.ToHexString(address.GetAddressBytes(), 0, 8)
            : address.ToString();
    }
}
