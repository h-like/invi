package com.invi.api.account;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.invi.api.common.GlobalExceptionHandler;
import com.invi.api.common.SchedulingConfiguration;
import com.invi.api.common.SecurityConfig;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

/** What a visitor sees at the HTTP boundary; counting and time are in AuthRateLimiterTest. */
@WebMvcTest(controllers = LocalAuthController.class, properties = "invi.frontend.base-url=https://test.example")
@Import({SecurityConfig.class, JwtAuthenticationFilter.class, GlobalExceptionHandler.class,
        LocalAuthService.class, AuthRateLimiter.class, SchedulingConfiguration.class})
@DirtiesContext(classMode = DirtiesContext.ClassMode.BEFORE_EACH_TEST_METHOD)
class LocalAuthRateLimitTest {

    @Autowired private MockMvc mvc;

    @MockitoBean private MemberRepository members;
    @MockitoBean private PasswordEncoder encoder;
    @MockitoBean private JwtService jwtService;
    @MockitoBean private CustomOAuth2UserService customOAuth2UserService;
    @MockitoBean private OAuth2LoginSuccessHandler oAuth2LoginSuccessHandler;

    private ResultActions login(String email, String password) throws Exception {
        return mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}"));
    }

    @Test
    void theEleventhWrongPasswordIsToldToWait() throws Exception {
        when(members.findByProviderAndProviderId(any(), any())).thenReturn(Optional.empty());
        for (int i = 0; i < 10; i++) login("owner@example.test", "wrong").andExpect(status().isUnauthorized());

        // Case do not make it another account.
        login("OWNER@example.test", "wrong")
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.message").value("로그인 시도가 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요."));
    }

    private ResultActions signup(String email, String password) throws Exception {
        return mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password
                        + "\",\"name\":\"Owner\",\"agreedToPolicies\":true}"));
    }

    @Test
    void askingWhichEmailsAreTakenIsStoppedLikeAnySignup() throws Exception {
        when(members.findByProviderAndProviderId(any(), any()))
                .thenReturn(Optional.of(Member.builder().build()));
        // An impossible password must not be a free way to ask.
        signup("owner@example.test", "가".repeat(25)).andExpect(status().isBadRequest());
        for (int i = 0; i < 10; i++) signup("owner" + i + "@example.test", "password123").andExpect(status().isConflict());

        signup("another@example.test", "password123")
                .andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"))
                .andExpect(jsonPath("$.message").value("가입 요청이 많아 잠시 막혔어요. 잠시 후 다시 시도해 주세요."));
    }
}
