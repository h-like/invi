package com.invi.api.account;

import com.invi.api.common.ConflictException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
@RequiredArgsConstructor
public class LocalAuthService {
    private final MemberRepository memberRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final AuthRateLimiter rateLimiter;
    private volatile String dummyHash;

    /** Signup over HTTP: a taken email counts too, so the answer cannot be used to list accounts. */
    public LocalAuthController.TokenResponse register(
            LocalAuthController.RegisterRequest request, String clientAddress) {
        // Before the permit and the lookup: a request that can never succeed learns nothing.
        requireHashablePassword(request.password());
        rateLimiter.acquireSignup(clientAddress);
        boolean answered = false;
        try {
            LocalAuthController.TokenResponse response = register(request);
            answered = true;
            return response;
        } catch (ConflictException ex) {
            answered = true;
            throw ex;
        } finally {
            if (!answered) rateLimiter.releaseSignup(clientAddress);
        }
    }

    /** Login over HTTP: only wrong credentials stay counted against the limit. */
    public LocalAuthController.TokenResponse login(LocalAuthController.LoginRequest request, String clientAddress) {
        String email = normalizeEmail(request.email());
        rateLimiter.acquireLogin(email, clientAddress);
        boolean wrongCredentials = false;
        try {
            return login(request);
        } catch (ResponseStatusException ex) {
            wrongCredentials = ex.getStatusCode() == HttpStatus.UNAUTHORIZED;
            throw ex;
        } finally {
            if (!wrongCredentials) rateLimiter.releaseLogin(email, clientAddress);
        }
    }

    /** Without the HTTP limit: startup account bootstrap only. */
    public LocalAuthController.TokenResponse register(LocalAuthController.RegisterRequest request) {
        requireHashablePassword(request.password());
        String email = normalizeEmail(request.email());
        if (memberRepository.findByProviderAndProviderId(AuthProvider.LOCAL, email).isPresent()) {
            throw new ConflictException("이미 가입된 이메일입니다.");
        }
        Member member = Member.builder()
                .provider(AuthProvider.LOCAL).providerId(email).email(email)
                .name(request.name().strip()).passwordHash(passwordEncoder.encode(request.password())).build();
        try {
            member = memberRepository.saveAndFlush(member);
        } catch (DataIntegrityViolationException ex) {
            if (memberRepository.findByProviderAndProviderId(AuthProvider.LOCAL, email).isPresent()) {
                throw new ConflictException("이미 가입된 이메일입니다.");
            }
            throw ex;
        }
        return new LocalAuthController.TokenResponse(jwtService.issue(member.getId()));
    }

    /** Without the HTTP limit: startup account bootstrap only. */
    public LocalAuthController.TokenResponse login(LocalAuthController.LoginRequest request) {
        Member member = memberRepository.findByProviderAndProviderId(AuthProvider.LOCAL, normalizeEmail(request.email()))
                .orElse(null);
        if (request.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw wrongCredentials();
        }
        String hash = member == null ? null : member.getPasswordHash();
        // Always run one hash check, so an unknown email is not answered faster than a real one.
        boolean matches = passwordEncoder.matches(request.password(), hash == null ? dummyHash() : hash);
        if (hash == null || !matches) {
            throw wrongCredentials();
        }
        return new LocalAuthController.TokenResponse(jwtService.issue(member.getId()));
    }

    private static ResponseStatusException wrongCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "이메일 또는 비밀번호가 올바르지 않습니다.");
    }

    /** Made by the same encoder, so checking against it costs the same as against a real hash. */
    private String dummyHash() {
        String hash = dummyHash;
        if (hash == null) {
            hash = passwordEncoder.encode("invi-timing-equalizer");
            dummyHash = hash;
        }
        return hash;
    }

    private static void requireHashablePassword(String password) {
        if (password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.");
        }
    }

    private String normalizeEmail(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }
}
