#version 420

in vec2 texCoord;
layout(binding = 0) uniform sampler2D depthTexture;
layout(binding = 1) uniform sampler2D normalTexture;
uniform mat4 inverseProjectionMatrix;

layout(location = 0) out vec4 fragmentColor;

vec3 homogenize(vec4 v)
{
    return vec3((1.0 / v.w) * v);
}

vec3 perpendicular(vec3 v)
{
    vec3 av = abs(v);
    if (av.x < av.y)
    {
        if (av.x < av.z) return vec3(0.0, -v.z, v.y);
        return vec3(-v.y, v.x, 0.0);
    }
    if (av.y < av.z) return vec3(-v.z, 0.0, v.x);
    return vec3(-v.y, v.x, 0.0);
}

void main()
{
    float fragmentDepth = texture(depthTexture, texCoord).r;
    vec4 ndc = vec4(
        texCoord * 2.0 - 1.0,
        fragmentDepth * 2.0 - 1.0,
        1.0
    );

    vec3 vs_pos = homogenize(inverseProjectionMatrix * ndc);
    vec3 vs_normal = normalize(texture(normalTexture, texCoord).xyz);
    vec3 vs_tangent = normalize(perpendicular(vs_normal));
    vec3 vs_bitangent = cross(vs_normal, vs_tangent);
    mat3 tbn = mat3(vs_tangent, vs_bitangent, vs_normal);

    fragmentColor = vec4(vec3(fragmentDepth), 1.0);
}