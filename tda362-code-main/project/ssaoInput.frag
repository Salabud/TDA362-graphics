#version 420

in vec3 viewSpaceNormal;
layout(location = 0) out vec4 normalColor;

void main()
{
    normalColor = vec4(normalize(viewSpaceNormal), 1.0);
}