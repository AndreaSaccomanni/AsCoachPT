using System.Net.Http;

namespace AsCoachPT.UI.Services;

/// <summary>
/// Invia una richiesta periodica al proprio endpoint pubblico per evitare lo
/// spin-down del piano Free di Render dopo 15 minuti di inattività.
/// La richiesta passa dall'edge Render e conta come traffico in ingresso.
/// </summary>
public sealed class KeepAliveService : BackgroundService
{
    private static readonly TimeSpan Intervallo = TimeSpan.FromMinutes(10);

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly ILogger<KeepAliveService> _logger;
    private readonly Uri _endpoint;

    public KeepAliveService(
        IHttpClientFactory httpClientFactory,
        ILogger<KeepAliveService> logger,
        IConfiguration configurazione)
    {
        _httpClientFactory = httpClientFactory;
        _logger = logger;

        var baseUrl = configurazione["KeepAlive:Url"];
        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            baseUrl = Environment.GetEnvironmentVariable("KEEPALIVE_URL");
        }
        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            baseUrl = Environment.GetEnvironmentVariable("RENDER_EXTERNAL_URL");
        }
        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            baseUrl = "https://ascoach.onrender.com";
        }

        _endpoint = new Uri($"{baseUrl.TrimEnd('/')}/health");
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Lascia completare avvio, migrazioni e primo deploy.
        await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);

        using var timer = new PeriodicTimer(Intervallo);

        while (true)
        {
            await PingAsync(stoppingToken);

            if (!await timer.WaitForNextTickAsync(stoppingToken))
            {
                return;
            }
        }
    }

    private async Task PingAsync(CancellationToken stoppingToken)
    {
        try
        {
            using var client = _httpClientFactory.CreateClient("keepalive");
            using var risposta = await client.GetAsync(_endpoint, stoppingToken);

            if (risposta.IsSuccessStatusCode)
            {
                _logger.LogDebug("Keepalive Render: {Stato} da {Endpoint}", (int)risposta.StatusCode, _endpoint);
            }
            else
            {
                _logger.LogWarning("Keepalive Render: risposta {Stato} da {Endpoint}", (int)risposta.StatusCode, _endpoint);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Arresto dell'applicazione: nessun errore da registrare.
        }
        catch (Exception eccezione)
        {
            _logger.LogWarning(eccezione, "Keepalive Render non riuscito verso {Endpoint}", _endpoint);
        }
    }
}
